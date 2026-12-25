from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from jose import jwt

from backend import auth, models_db
from backend.main import app
from backend.routers import oauth_router
from backend.services import session_service

PASSWORD = "Forest-River-2026"
ORIGIN = {"Origin": "http://localhost:5173"}


@pytest.fixture()
def user(db_session):
    row = models_db.User(
        email="sessions@dublajlab.com",
        password_hash=auth.get_password_hash(PASSWORD),
        display_name="Session User",
        email_verified=True,
    )
    db_session.add(row)
    db_session.commit()
    return row


def _mobile_login() -> str:
    response = TestClient(app).post(
        "/api/auth/mobile/login",
        json={"email": "sessions@dublajlab.com", "password": PASSWORD},
    )
    assert response.status_code == 200
    return response.json()["access_token"]


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _me(token: str) -> int:
    return TestClient(app).get("/api/auth/me", headers=_bearer(token)).status_code


def _claims(token: str) -> dict:
    return jwt.decode(token, auth.SECRET_KEY, algorithms=[auth.ALGORITHM])


def test_mobile_logout_ends_only_that_session(user):
    phone, tablet = _mobile_login(), _mobile_login()
    client = TestClient(app)

    assert client.post("/api/auth/logout", headers=_bearer(phone)).status_code == 200
    # A repeated logout is harmless.
    assert client.post("/api/auth/logout", headers=_bearer(phone)).status_code == 200

    assert _me(phone) == 401
    assert _me(tablet) == 200


def test_copied_cookie_stops_working_after_web_logout(user, monkeypatch):
    monkeypatch.setenv("AUTH_COOKIE_ONLY", "true")
    client = TestClient(app)
    client.post(
        "/api/auth/login",
        json={"email": "sessions@dublajlab.com", "password": PASSWORD},
    )
    copied = client.cookies["dublajlab_session"]
    assert _me(copied) == 200

    assert client.post("/api/auth/logout", headers=ORIGIN).status_code == 200

    assert _me(copied) == 401


def test_foreign_site_cannot_log_a_visitor_out(user, monkeypatch):
    monkeypatch.setenv("AUTH_COOKIE_ONLY", "true")
    client = TestClient(app)
    client.post(
        "/api/auth/login",
        json={"email": "sessions@dublajlab.com", "password": PASSWORD},
    )
    evil = {"Origin": "https://evil.example"}

    assert client.post("/api/auth/logout", headers=evil).status_code == 403
    assert client.post("/api/auth/logout-everywhere", headers=evil).status_code == 403
    assert client.get("/api/auth/me").status_code == 200


@pytest.mark.parametrize("headers", [{}, _bearer("not-a-token")])
def test_logout_without_a_valid_session_is_fine(user, headers):
    assert TestClient(app).post("/api/auth/logout", headers=headers).status_code == 200


def test_session_from_before_this_version_can_be_logged_out(user):
    now = datetime.now(timezone.utc)
    old = jwt.encode(
        {"sub": user.id, "iat": now.timestamp(), "exp": now + timedelta(days=3)},
        auth.SECRET_KEY,
        algorithm=auth.ALGORITHM,
    )
    assert _me(old) == 200

    TestClient(app).post("/api/auth/logout", headers=_bearer(old))

    assert _me(old) == 401


def test_logout_everywhere_ends_all_sessions_but_not_new_ones(user):
    phone, tablet = _mobile_login(), _mobile_login()

    response = TestClient(app).post("/api/auth/logout-everywhere", headers=_bearer(tablet))

    assert response.status_code == 200
    assert (_me(phone), _me(tablet)) == (401, 401)
    assert _me(_mobile_login()) == 200


def test_logout_everywhere_leaves_other_accounts_alone(user, auth_headers_factory):
    other = auth_headers_factory()
    TestClient(app).post("/api/auth/logout-everywhere", headers=_bearer(_mobile_login()))
    assert TestClient(app).get("/api/auth/me", headers=other).status_code == 200


def test_logout_everywhere_needs_a_session(db_session):
    assert TestClient(app).post("/api/auth/logout-everywhere").status_code == 401


def test_ended_session_counts_as_a_guest_on_public_pages(user, db_session):
    token = _mobile_login()
    TestClient(app).post("/api/auth/logout", headers=_bearer(token))
    assert session_service.load_session(db_session, token) is None
    assert TestClient(app).get("/api/public/dubs", headers=_bearer(token)).status_code == 200


def test_app_session_is_long_but_fits_the_phone_timer(user):
    claims = _claims(_mobile_login())
    remaining = claims["exp"] - datetime.now(timezone.utc).timestamp()
    assert remaining > 20 * 86400
    assert remaining * 1000 < 2**31


def test_refresh_extends_the_same_session(user):
    started = datetime.now(timezone.utc) - timedelta(days=15)
    first = auth.create_access_token(
        {"sub": user.id, "client": "mobile", "iat": started.timestamp()}, timedelta(days=6)
    )

    response = TestClient(app).post("/api/auth/mobile/refresh", headers=_bearer(first))

    assert response.status_code == 200
    second = response.json()["access_token"]
    before, after = _claims(first), _claims(second)
    assert after["exp"] > before["exp"] + 10 * 86400
    assert (after["jti"], after["iat"]) == (before["jti"], before["iat"])
    # Logging out with the new copy also ends the old one.
    TestClient(app).post("/api/auth/logout", headers=_bearer(second))
    assert (_me(first), _me(second)) == (401, 401)


def test_refresh_stops_at_the_maximum_session_age(user):
    def refresh(age_days: float):
        started = datetime.now(timezone.utc) - timedelta(days=age_days)
        token = auth.create_access_token(
            {"sub": user.id, "client": "mobile", "iat": started.timestamp()}, timedelta(days=1)
        )
        return TestClient(app).post("/api/auth/mobile/refresh", headers=_bearer(token))

    assert refresh(175).json()["expires_in"] <= 5 * 86400
    assert refresh(181).status_code == 400


def test_refresh_is_refused_after_logout_and_for_web_sessions(user):
    ended = _mobile_login()
    TestClient(app).post("/api/auth/logout", headers=_bearer(ended))
    client = TestClient(app)
    assert client.post("/api/auth/mobile/refresh", headers=_bearer(ended)).status_code == 401

    web = session_service.create_session_token(user)
    assert client.post("/api/auth/mobile/refresh", headers=_bearer(web)).status_code == 400
    browser = {**_bearer(_mobile_login()), **ORIGIN}
    assert client.post("/api/auth/mobile/refresh", headers=browser).status_code == 400


def test_admin_token_ends_with_its_session(user, db_session, monkeypatch):
    user.role = "admin"
    user.mfa_enabled = True
    user.mfa_secret_encrypted = "unused"
    db_session.commit()
    monkeypatch.setattr("backend.routers.auth_router.decrypt_totp_secret", lambda _: "secret")
    monkeypatch.setattr("backend.routers.auth_router.matching_totp_step", lambda *_: 7)
    session = _mobile_login()
    client = TestClient(app)
    verified = client.post(
        "/api/auth/mfa/verify", json={"code": "123456"}, headers=_bearer(session)
    )
    assert verified.status_code == 200
    admin = verified.json()["access_token"]
    assert _me(admin) == 200

    client.post("/api/auth/logout", headers=_bearer(session))

    assert _me(admin) == 401


def test_app_sign_in_does_not_sign_in_the_phone_browser(monkeypatch):
    monkeypatch.setenv("AUTH_COOKIE_ONLY", "true")
    app_redirect = oauth_router._frontend_redirect("dublajlab://oauth-callback", "tok")
    web_redirect = oauth_router._frontend_redirect("http://localhost:5173", "tok")
    assert "dublajlab_session=" not in str(app_redirect.headers.getlist("set-cookie"))
    assert "dublajlab_session=tok" in str(web_redirect.headers.getlist("set-cookie"))


def test_old_logout_records_are_removed(db_session):
    now = datetime.now(timezone.utc)
    db_session.add_all([
        models_db.RevokedSession(session_id="old", expires_at=now - timedelta(minutes=1)),
        models_db.RevokedSession(session_id="new", expires_at=now + timedelta(days=1)),
    ])
    db_session.commit()

    assert session_service.delete_expired_revocations(db_session) == 1
    assert [row.session_id for row in db_session.query(models_db.RevokedSession)] == ["new"]
