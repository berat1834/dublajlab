from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from backend import auth, models_db
from backend.main import app
from backend.services import weekly_dub_service
from backend.services.storage_provider import LocalStorageProvider

client = TestClient(app)


def _user(db, name: str, role: str = "user") -> tuple[models_db.User, dict[str, str]]:
    user = models_db.User(
        email=f"{uuid4()}@dublajlab.com", display_name=name, role=role, mfa_enabled=role == "admin",
    )
    db.add(user)
    db.commit()
    claims = {"sub": user.id, **({"amr": "totp"} if role == "admin" else {})}
    return user, {"Authorization": f"Bearer {auth.create_access_token(claims)}"}


@pytest.fixture(autouse=True)
def files_exist(monkeypatch):
    monkeypatch.setattr(
        "backend.routers.public_router.existing_files", lambda _provider, names: set(names)
    )
    monkeypatch.setattr(
        "backend.routers.public_router.storage.get_output_metadata", lambda _id: {}
    )
    monkeypatch.setattr(
        LocalStorageProvider, "get_public_url", lambda _self, name: f"/media/{name}"
    )


def _dub(db, owner: models_db.User, title: str = "Dub") -> models_db.DubbingProject:
    project = models_db.DubbingProject(
        user_id=owner.id, source_type="upload", title=title, status="completed", visibility="public",
    )
    db.add(project)
    db.flush()
    db.add(models_db.DubbingExport(
        project_id=project.id, output_video_id=str(uuid4()),
        retention_expires_at=datetime.now(timezone.utc) + timedelta(days=20),
    ))
    db.commit()
    return project


def _comment(db, project, author, body="merhaba") -> models_db.DubbingComment:
    comment = models_db.DubbingComment(project_id=project.id, user_id=author.id, body=body)
    db.add(comment)
    db.commit()
    return comment


def _titles(headers=None) -> set[str]:
    return {dub["title"] for dub in client.get("/api/public/dubs", headers=headers).json()}


def _block(headers, user) -> int:
    return client.post("/api/me/blocks", json={"user_id": user.id}, headers=headers).status_code


# --- blocking ---------------------------------------------------------------

def test_block_hides_dubs_and_comments_only_for_the_blocker(db_session):
    viewer, viewer_h = _user(db_session, "Viewer")
    rude, rude_h = _user(db_session, "Rude")
    kind, _ = _user(db_session, "Kind")
    _dub(db_session, rude, "rude dub")
    shared = _dub(db_session, kind, "kind dub")
    _comment(db_session, shared, rude, "bad")
    _comment(db_session, shared, kind, "good")

    assert _block(viewer_h, rude) == 204
    assert _block(viewer_h, rude) == 204  # a double tap is harmless

    assert _titles(viewer_h) == {"kind dub"}
    assert _titles() == _titles(rude_h) == {"rude dub", "kind dub"}
    url = f"/api/public/dubs/{shared.id}"
    assert [c["body"] for c in client.get(f"{url}/comments", headers=viewer_h).json()] == ["good"]
    assert len(client.get(f"{url}/comments").json()) == 2
    card = client.get(url, headers=viewer_h).json()
    assert (card["comment_count"], card["top_comment"]["body"]) == (1, "good")


def test_blocked_dub_link_explains_itself_and_unblocking_restores_it(db_session):
    _, viewer_h = _user(db_session, "Viewer")
    rude, _ = _user(db_session, "Rude")
    dub = _dub(db_session, rude, "rude dub")
    _block(viewer_h, rude)

    response = client.get(f"/api/public/dubs/{dub.id}", headers=viewer_h)
    assert response.status_code == 404
    assert "engelledin" in response.json()["detail"]
    assert client.get("/api/me/blocks", headers=viewer_h).json() == [
        {"user_id": rude.id, "display_name": "Rude"}
    ]

    assert client.delete(f"/api/me/blocks/{rude.id}", headers=viewer_h).status_code == 204
    assert client.get("/api/me/blocks", headers=viewer_h).json() == []
    assert _titles(viewer_h) == {"rude dub"}


def test_blocked_user_cannot_comment_on_the_blockers_dub(db_session):
    owner, owner_h = _user(db_session, "Owner")
    rude, rude_h = _user(db_session, "Rude")
    dub = _dub(db_session, owner)
    url = f"/api/public/dubs/{dub.id}/comments"
    assert client.post(url, json={"body": "one"}, headers=rude_h).status_code == 201
    _block(owner_h, rude)
    assert client.post(url, json={"body": "two"}, headers=rude_h).status_code == 403


def test_block_rules(db_session):
    user, headers = _user(db_session, "Me")
    assert _block(headers, user) == 400
    assert client.post("/api/me/blocks", json={"user_id": "nobody"}, headers=headers).status_code == 404
    assert client.post("/api/me/blocks", json={"user_id": user.id}).status_code == 401


def test_a_block_does_not_change_the_weekly_dub_for_others(db_session):
    viewer, viewer_h = _user(db_session, "Viewer")
    owner, _ = _user(db_session, "Owner")
    dub = _dub(db_session, owner, "weekly")
    week = weekly_dub_service.current_week()
    weekly_dub_service.store_selection(db_session, week, dub.id, source="auto")
    _block(viewer_h, owner)

    assert client.get("/api/public/weekly-dub", headers=viewer_h).json()["dub"] is None
    assert client.get("/api/public/weekly-dub").json()["dub"]["title"] == "weekly"


# --- reports ----------------------------------------------------------------

def test_comment_report_and_hiding_only_that_comment(db_session):
    owner, _ = _user(db_session, "Owner")
    writer, _ = _user(db_session, "Writer")
    _, reader_h = _user(db_session, "Reader")
    _, admin_h = _user(db_session, "Admin", "admin")
    dub = _dub(db_session, owner)
    comment = _comment(db_session, dub, writer, "insult")
    url = f"/api/public/dubs/{dub.id}/comments/{comment.id}/report"

    assert client.post(url, json={"reason": "inappropriate"}, headers=reader_h).status_code == 201
    assert client.post(url, json={"reason": "inappropriate"}, headers=reader_h).status_code == 409
    [report] = client.get("/api/admin/reports", headers=admin_h).json()
    assert (report["target_type"], report["comment_body"], report["reported_user_name"]) == (
        "comment", "insult", "Writer"
    )
    assert report["comment_hidden"] is False

    done = client.patch(f"/api/admin/reports/{report['id']}?status=action_taken", headers=admin_h)
    assert done.status_code == 200
    [report] = client.get("/api/admin/reports", headers=admin_h).json()
    assert (report["comment_hidden"], report["project_hidden"]) == (True, False)
    assert client.get(f"/api/public/dubs/{dub.id}/comments").json() == []
    assert _titles() == {"Dub"}
    # Gone now, so it cannot be reported again.
    assert client.post(url, json={"reason": "other"}, headers=reader_h).status_code == 404


def test_user_report_closes_the_account_and_it_can_be_opened_again(db_session):
    rude, rude_h = _user(db_session, "Rude")
    kind, _ = _user(db_session, "Kind")
    _, admin_h = _user(db_session, "Admin", "admin")
    dub = _dub(db_session, rude, "rude dub")
    other = _dub(db_session, kind, "kind dub")
    _comment(db_session, other, rude)

    response = client.post(
        f"/api/public/dubs/{dub.id}/report", json={"reason": "inappropriate", "target": "user"}
    )
    assert response.status_code == 201
    [report] = client.get("/api/admin/reports", headers=admin_h).json()
    assert (report["target_type"], report["reported_user_id"]) == ("user", rude.id)

    client.patch(f"/api/admin/reports/{report['id']}?status=action_taken", headers=admin_h)
    assert client.get("/api/auth/me", headers=rude_h).status_code == 401
    assert _titles() == {"kind dub"}
    assert client.get(f"/api/public/dubs/{other.id}/comments").json() == []
    assert client.get(f"/api/public/dubs/{other.id}").json()["comment_count"] == 0
    assert client.get("/api/admin/reports", headers=admin_h).json()[0]["user_disabled"] is True

    client.patch(f"/api/admin/users/{rude.id}/active?active=true", headers=admin_h)
    assert _titles() == {"kind dub", "rude dub"}
    [report] = client.get("/api/admin/reports", headers=admin_h).json()
    assert (report["status"], report["user_disabled"]) == ("reviewed", False)


def test_an_admin_account_cannot_be_closed_and_users_cannot_close_accounts(db_session):
    admin, admin_h = _user(db_session, "Admin", "admin")
    user, user_h = _user(db_session, "User")
    assert client.patch(f"/api/admin/users/{admin.id}/active?active=false", headers=admin_h).status_code == 400
    assert client.patch(f"/api/admin/users/{admin.id}/active?active=false", headers=user_h).status_code == 403


def test_nobody_reports_their_own_comment(db_session):
    owner, owner_h = _user(db_session, "Owner")
    dub = _dub(db_session, owner)
    comment = _comment(db_session, dub, owner)
    base = f"/api/public/dubs/{dub.id}"
    for url, target in ((f"{base}/comments/{comment.id}/report", "content"), (f"{base}/report", "user")):
        response = client.post(url, json={"reason": "other", "target": target}, headers=owner_h)
        assert response.status_code == 400


def test_dub_report_from_an_older_app_still_hides_the_dub(db_session):
    owner, _ = _user(db_session, "Owner")
    _, admin_h = _user(db_session, "Admin", "admin")
    dub = _dub(db_session, owner)
    assert client.post(f"/api/public/dubs/{dub.id}/report", json={"reason": "copyright"}).status_code == 201
    [report] = client.get("/api/admin/reports", headers=admin_h).json()
    assert report["target_type"] == "dub"
    client.patch(f"/api/admin/reports/{report['id']}?status=action_taken", headers=admin_h)
    assert _titles() == set()


def test_deleting_an_account_clears_blocks_and_its_name_in_reports(db_session):
    owner, owner_h = _user(db_session, "Owner")
    leaver, leaver_h = _user(db_session, "Leaver")
    dub = _dub(db_session, owner)
    comment = _comment(db_session, dub, leaver)
    client.post(f"/api/public/dubs/{dub.id}/comments/{comment.id}/report", json={"reason": "other"})
    _block(owner_h, leaver)
    _block(leaver_h, owner)

    response = client.request(
        "DELETE", "/api/me/account", json={"confirmation": "Leaver"}, headers=leaver_h
    )

    assert response.status_code == 204
    assert db_session.query(models_db.UserBlock).count() == 0
    report = db_session.query(models_db.ContentReport).one()
    assert (report.reported_user_id, report.reported_user_name) == (None, None)


# --- terms ------------------------------------------------------------------

def test_terms_are_stored_at_sign_up_or_accepted_later(db_session, monkeypatch):
    monkeypatch.setenv("EMAIL_VERIFICATION_REQUIRED", "false")

    def register(email: str, **extra):
        return client.post("/api/auth/register", json={
            "email": email, "password": "Forest-River-2026", "display_name": "New User", **extra,
        }).json()

    assert register("a@dublajlab.com", accept_terms=True)["terms_accepted"] is True
    assert register("b@dublajlab.com")["terms_accepted"] is False

    user, headers = _user(db_session, "Old")
    assert client.get("/api/auth/me", headers=headers).json()["terms_accepted"] is False
    assert client.post("/api/me/accept-terms", headers=headers).status_code == 200
    assert client.get("/api/auth/me", headers=headers).json()["terms_accepted"] is True
    # New terms: everybody is asked once more.
    monkeypatch.setattr(models_db, "TERMS_VERSION", "2099-01-01")
    assert client.get("/api/auth/me", headers=headers).json()["terms_accepted"] is False


def test_terms_need_a_session(db_session):
    assert client.post("/api/me/accept-terms").status_code == 401


def test_closed_account_leaves_no_open_door_to_its_dub(db_session):
    owner, _ = _user(db_session, "Owner")
    viewer, viewer_h = _user(db_session, "Viewer")
    dub = _dub(db_session, owner)
    video = db_session.query(models_db.DubbingExport).filter_by(project_id=dub.id).one().output_video_id
    owner.is_active = False
    db_session.commit()

    base = f"/api/public/dubs/{dub.id}"
    assert client.get(f"/api/video/download/{video}").status_code == 404
    assert "yetkin yok" in client.get(f"/api/video/download/{video}").json()["detail"]
    assert client.get(f"{base}/comments").status_code == 404
    assert client.post(f"{base}/comments", json={"body": "x"}, headers=viewer_h).status_code == 404
    assert client.post(f"{base}/like", headers=viewer_h).status_code == 404
    assert client.post(f"{base}/view").status_code == 404
    assert client.post(f"{base}/report", json={"reason": "other"}).status_code == 404


def test_decided_report_survives_the_reporters_account_without_their_data(db_session):
    reporter, reporter_h = _user(db_session, "Reporter")
    for state in ("action_taken", "pending"):
        db_session.add(models_db.ContentReport(
            project_id="p", reporter_user_id=reporter.id, reason="other", details="my words",
            target_type="user", reported_user_id="someone", status=state,
        ))
    db_session.commit()
    reply = client.request("DELETE", "/api/me/account", json={"confirmation": "Reporter"}, headers=reporter_h)
    assert reply.status_code == 204
    left = db_session.query(models_db.ContentReport).one()
    assert (left.status, left.reporter_user_id, left.details) == ("action_taken", None, None)


def test_maker_can_report_an_ai_result(db_session):
    owner, headers = _user(db_session, "Maker")
    _, other_headers = _user(db_session, "Other")
    _, admin_headers = _user(db_session, "Admin", role="admin")
    project = _dub(db_session, owner, "AI dub")
    project.visibility = "private"
    db_session.commit()
    output_id = db_session.query(models_db.DubbingExport.output_video_id).filter_by(
        project_id=project.id
    ).scalar()
    url = f"/api/public/ai-results/{output_id}/report"
    body = {"reason": "inappropriate", "details": "kötü bir kelime söyledi"}

    assert client.post(url, json=body).status_code == 401
    # Somebody else's private dub looks as if it did not exist.
    assert client.post(url, json=body, headers=other_headers).status_code == 404
    assert client.post(url, json={"reason": "copyright"}, headers=headers).status_code == 422
    assert client.post(url, json=body, headers=headers).status_code == 201
    assert client.post(url, json=body, headers=headers).status_code == 409

    report = next(
        item for item in client.get("/api/admin/reports", headers=admin_headers).json()
        if item["project_id"] == project.id
    )
    assert report["target_type"] == "ai_result"
    assert report["reported_user_id"] is None

    # The maker must not lose the dub because they reported the AI voice.
    refused = client.patch(
        f"/api/admin/reports/{report['id']}?status=action_taken", headers=admin_headers
    )
    assert refused.status_code == 400
    reviewed = client.patch(
        f"/api/admin/reports/{report['id']}?status=reviewed", headers=admin_headers
    )
    assert reviewed.status_code == 200
    db_session.refresh(project)
    assert project.moderation_status == "visible"
