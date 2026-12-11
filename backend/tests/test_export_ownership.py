"""Hesapla yüklenen video başka bir hesap ya da anonim istekle export edilemez (QA 13)."""

from uuid import uuid4

from fastapi.testclient import TestClient

from backend import auth, models_db
from backend.main import app
from backend.routers import jobs

client = TestClient(app)


def _user(db_session) -> models_db.User:
    user = models_db.User(email=f"{uuid4().hex[:8]}@dublajlab.com", password_hash="x", display_name="Owner")
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


def _stub_video(monkeypatch, owner_id):
    storage = jobs.dubbing_job_service.storage_service
    monkeypatch.setattr(storage, "get_video_path", lambda _video_id: "input.mp4")
    monkeypatch.setattr(
        storage,
        "get_video_metadata",
        lambda _video_id: {"duration_seconds": 5.0, "original_filename": "a.mp4", "owner_user_id": owner_id},
    )
    monkeypatch.setattr(jobs, "ensure_media_tools", lambda: None)


def _subtitle_export(headers=None):
    return client.post(
        "/api/jobs/dubbing-subtitles",
        headers=headers or {},
        json={"video_id": str(uuid4()), "timeline": [{"id": "line-1", "start": 0, "end": 1, "text": "Merhaba"}]},
    )


def test_other_account_cannot_export_someone_elses_upload(db_session, monkeypatch):
    owner, stranger = _user(db_session), _user(db_session)
    _stub_video(monkeypatch, owner.id)

    response = _subtitle_export({"Authorization": f"Bearer {auth.create_access_token({'sub': stranger.id})}"})

    assert response.status_code == 404
    assert response.json()["detail"] == "Video bulunamadı."


def test_anonymous_request_cannot_export_an_account_upload(db_session, monkeypatch):
    owner = _user(db_session)
    _stub_video(monkeypatch, owner.id)

    assert _subtitle_export().status_code == 404


def test_ensure_video_owner_rules():
    owner = models_db.User(id="owner-id", email="o@x.com", display_name="O")
    stranger = models_db.User(id="other-id", email="s@x.com", display_name="S")

    jobs.ensure_video_owner({"owner_user_id": None}, None)
    jobs.ensure_video_owner({"owner_user_id": None}, stranger)
    jobs.ensure_video_owner({"owner_user_id": "owner-id"}, owner)
    for user in (None, stranger):
        try:
            jobs.ensure_video_owner({"owner_user_id": "owner-id"}, user)
        except Exception as exc:  # HTTPException
            assert getattr(exc, "status_code", None) == 404
        else:
            raise AssertionError("Sahibi olmayan istek reddedilmeliydi.")
