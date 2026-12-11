"""QA 19-23: bilgi sızıntısı, health, beğeni yarışı, 401 mesajı ve IP bazlı giriş sınırı."""

import os
import secrets
import subprocess
import sys
from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError

from backend import auth, models_db
from backend.main import app

client = TestClient(app)
REPO_ROOT = Path(__file__).resolve().parents[2]


def test_health_answers_head_requests():
    assert client.head("/api/health").status_code == 200
    assert client.get("/api/health").json()["status"] == "ok"


def test_ffmpeg_status_does_not_expose_paths_or_version():
    body = client.get("/api/system/ffmpeg").json()
    assert set(body) == {"available", "message"}


def test_api_docs_are_disabled_in_production():
    script = (
        "from backend.main import app; "
        "print(app.openapi_url, app.docs_url, app.redoc_url)"
    )
    env = {
        **os.environ,
        "APP_ENV": "production",
        "DATABASE_URL": "sqlite:///:memory:",
        # Yalnızca bu test süreci için rastgele üretilir; gerçek bir anahtar değildir.
        "JWT_SECRET": secrets.token_urlsafe(48),
    }
    result = subprocess.run(
        [sys.executable, "-c", script], cwd=REPO_ROOT, env=env, capture_output=True, text=True, timeout=120
    )
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip().splitlines()[-1] == "None None None"


def test_unauthorized_message_is_plain_language():
    detail = client.get("/api/auth/me").json()["detail"]
    assert detail == "Oturumun geçersiz veya süresi dolmuş. Lütfen yeniden giriş yap."


def test_login_failures_from_one_ip_across_many_emails_are_limited():
    statuses = [
        client.post(
            "/api/auth/login", json={"email": f"stuffing-{index}@dublajlab.com", "password": "Wrong-Pass-2026"}
        ).status_code
        for index in range(51)
    ]
    assert statuses[:50] == [400] * 50
    assert statuses[50] == 429


def test_concurrent_duplicate_like_does_not_error(db_session, monkeypatch):
    owner = models_db.User(email=f"{uuid4().hex[:8]}@dublajlab.com", password_hash="x", display_name="Owner")
    db_session.add(owner)
    db_session.commit()
    project = models_db.DubbingProject(
        user_id=owner.id, source_type="upload", title="Like", status="completed", visibility="public"
    )
    db_session.add(project)
    db_session.commit()

    # Yarışı taklit eder: "beğeni var mı" sorgusu boş döner, ama kayıt sırasında tekillik kısıtı patlar.
    class RacingSession:
        def __init__(self, inner):
            self._inner = inner

        def __getattr__(self, name):
            return getattr(self._inner, name)

        def commit(self):
            raise IntegrityError("INSERT", {}, Exception("uq_project_user_like"))

    from backend.database import get_db
    from backend.tests.conftest import TestingSessionLocal

    def racing_db():
        db = TestingSessionLocal()
        try:
            yield RacingSession(db)
        finally:
            db.close()

    app.dependency_overrides[get_db] = racing_db
    try:
        response = client.post(
            f"/api/public/dubs/{project.id}/like",
            headers={"Authorization": f"Bearer {auth.create_access_token({'sub': owner.id})}"},
        )
    finally:
        from backend.tests.conftest import override_get_db

        app.dependency_overrides[get_db] = override_get_db
    assert response.status_code == 200
