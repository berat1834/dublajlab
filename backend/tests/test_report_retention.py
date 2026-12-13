import asyncio
from unittest.mock import MagicMock
from uuid import uuid4

import httpx
import pytest
from fastapi import Depends
from fastapi.testclient import TestClient

from backend import auth
from backend.database import get_db
from backend.main import app
from backend.models_db import ContentReport, DubbingExport, DubbingProject, User
from backend.routers import public_router
from backend.routers.auth_router import get_current_user
from backend.services import report_service
from backend.services.rate_limit_service import export_rate_limiter

client = TestClient(app)


@pytest.fixture(autouse=True)
def clean_state():
    asyncio.run(export_rate_limiter.reset())
    yield
    app.dependency_overrides.pop(get_current_user, None)
    asyncio.run(export_rate_limiter.reset())


def make_user(db, **values) -> User:
    user = User(email=f"{uuid4().hex}@example.com", display_name="Video Sahibi", **values)
    db.add(user)
    db.commit()
    return user


def sign_in(user_id: str) -> None:
    """The route gets the user from its own session, as in production."""

    def current_user(db=Depends(get_db)):
        return db.get(User, user_id)

    app.dependency_overrides[get_current_user] = current_user


def make_project(db, owner: User) -> DubbingProject:
    project = DubbingProject(
        user_id=owner.id, source_type="upload", title="Bildirilen <video>",
        status="completed", visibility="public", moderation_status="visible",
    )
    db.add(project)
    db.commit()
    return project


def report(project_id: str, details: str = "Bu video bana ait"):
    return client.post(
        f"/api/public/dubs/{project_id}/report",
        json={"reason": "copyright", "details": details},
    )


def admin_reports(db, project_id: str) -> list[dict]:
    admin = make_user(db, role="admin", mfa_enabled=True)
    app.dependency_overrides[get_current_user] = lambda: admin
    token = auth.create_access_token({"sub": admin.id, "amr": "totp"})
    response = client.get("/api/admin/reports", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 200
    return [item for item in response.json() if item["project_id"] == project_id]


def test_report_survives_when_owner_deletes_the_dub(db_session):
    owner = make_user(db_session)
    project_id = make_project(db_session, owner).id
    assert report(project_id).status_code == 201

    sign_in(owner.id)
    assert client.delete(f"/api/me/projects/{project_id}").status_code == 204

    db_session.expire_all()
    assert db_session.get(DubbingProject, project_id) is None
    [item] = admin_reports(db_session, project_id)
    assert item["status"] == "pending"
    assert item["details"] == "Bu video bana ait"
    assert item["project_title"] == "Bildirilen <video>"
    assert item["project_owner_name"] == "Video Sahibi"
    assert item["content_deleted_at"]


def test_account_deletion_keeps_the_report_without_the_owner_name(db_session):
    owner = make_user(db_session)
    project_id = make_project(db_session, owner).id
    assert report(project_id).status_code == 201

    sign_in(owner.id)
    response = client.request(
        "DELETE", "/api/me/account", json={"confirmation": "Video Sahibi", "password": ""}
    )
    assert response.status_code == 204, response.text

    db_session.expire_all()
    [item] = admin_reports(db_session, project_id)
    assert item["project_title"] == "Bildirilen <video>"
    assert item["project_owner_name"] is None
    assert item["content_deleted_at"]


def test_old_report_without_snapshot_shows_the_live_title(db_session):
    project = make_project(db_session, make_user(db_session))
    db_session.add(ContentReport(project_id=project.id, reason="other"))
    db_session.commit()

    [item] = admin_reports(db_session, project.id)
    assert item["project_title"] == "Bildirilen <video>"
    assert item["project_owner_name"] == "Video Sahibi"
    assert item["content_deleted_at"] is None


def test_alert_is_sent_once_per_dub_and_escapes_user_text(db_session, monkeypatch):
    sent: list[dict] = []
    monkeypatch.setenv("MODERATION_ALERT_EMAIL", "moderator@example.com")
    monkeypatch.setattr(report_service, "deliver_email", lambda **mail: sent.append(mail))
    owner = make_user(db_session)
    first, second = make_project(db_session, owner).id, make_project(db_session, owner).id

    assert report(first, "<script>x</script>").status_code == 201
    assert report(first).status_code == 201
    assert report(second).status_code == 201

    assert len(sent) == 2
    assert sent[0]["recipient"] == "moderator@example.com"
    assert "Telif hakkı" in sent[0]["text_content"]
    assert "/admin/moderasyon" in sent[0]["text_content"]
    assert "<script>" not in sent[0]["html_content"]
    assert "Bildirilen &lt;video&gt;" in sent[0]["html_content"]


def test_daily_alert_total_is_capped(monkeypatch):
    monkeypatch.setenv("MODERATION_ALERT_EMAIL", "moderator@example.com")

    async def run():
        return [await report_service.alert_allowed(uuid4().hex) for _ in range(25)]

    assert sum(asyncio.run(run())) == report_service.ALERTS_PER_DAY


def test_no_alert_without_configured_address(db_session, monkeypatch):
    monkeypatch.delenv("MODERATION_ALERT_EMAIL", raising=False)
    monkeypatch.setattr(report_service, "deliver_email", lambda **mail: pytest.fail("mail"))
    assert report(make_project(db_session, make_user(db_session)).id).status_code == 201


def test_mail_failure_does_not_lose_the_report(db_session, monkeypatch):
    def fail(**mail):
        raise httpx.ConnectError("down")

    monkeypatch.setenv("MODERATION_ALERT_EMAIL", "moderator@example.com")
    monkeypatch.setattr(report_service, "deliver_email", fail)
    project = make_project(db_session, make_user(db_session))
    assert report(project.id).status_code == 201
    assert db_session.query(ContentReport).filter_by(project_id=project.id).count() == 1


def test_hidden_dub_can_be_restored_from_its_report(db_session, monkeypatch):
    project = make_project(db_session, make_user(db_session))
    db_session.add(DubbingExport(project_id=project.id, output_video_id="out", download_url="/out"))
    db_session.commit()
    monkeypatch.setattr(public_router, "storage", MagicMock(
        get_output_metadata=lambda *args: {"stored_filename": "out.mp4"}
    ))
    provider = MagicMock()
    provider.file_exists.return_value = True
    provider.get_public_url.return_value = "https://media.example.com/out.mp4"
    monkeypatch.setattr(public_router, "get_storage_provider", lambda: provider)

    def is_public() -> bool:
        listed = any(item["project_id"] == project.id for item in client.get("/api/public/dubs").json())
        opened = client.get(f"/api/public/dubs/{project.id}").status_code == 200
        assert listed == opened
        return opened

    assert is_public()
    assert report(project.id).status_code == 201
    assert report(project.id, "ikinci").status_code == 201
    first = admin_reports(db_session, project.id)[0]
    admin = app.dependency_overrides[get_current_user]()
    headers = {"Authorization": f"Bearer {auth.create_access_token({'sub': admin.id, 'amr': 'totp'})}"}

    client.patch(f"/api/admin/reports/{first['id']}?status=action_taken", headers=headers)
    assert not is_public()
    assert all(item["project_hidden"] for item in admin_reports(db_session, project.id))

    restored = client.patch(
        f"/api/admin/projects/{project.id}/moderation?moderation_status=visible", headers=headers
    )
    assert restored.status_code == 200
    assert is_public()
    after = admin_reports(db_session, project.id)
    assert not any(item["project_hidden"] for item in after)
    assert sorted(item["status"] for item in after) == ["pending", "reviewed"]
