"""Devre dışı bırakılan hesaplar, oturumu isteğe bağlı uç noktalarda da tanınmamalı."""

from starlette.requests import Request

from backend import auth, models_db
from backend.routers.auth_router import get_current_user_optional
from backend.tests.conftest import TestingSessionLocal


def _request_with_token(token: str) -> Request:
    return Request({
        "type": "http",
        "method": "GET",
        "path": "/",
        "headers": [(b"authorization", f"Bearer {token}".encode())],
    })


def _user(db_session, *, active: bool) -> models_db.User:
    user = models_db.User(
        email=f"optional-{'active' if active else 'inactive'}@dublajlab.com",
        password_hash="x",
        display_name="Optional",
        is_active=active,
    )
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


def test_inactive_user_is_treated_as_anonymous(db_session):
    user = _user(db_session, active=False)
    token = auth.create_access_token({"sub": user.id})
    db = TestingSessionLocal()
    try:
        assert get_current_user_optional(_request_with_token(token), db) is None
    finally:
        db.close()


def test_active_user_is_still_recognised(db_session):
    user = _user(db_session, active=True)
    token = auth.create_access_token({"sub": user.id})
    db = TestingSessionLocal()
    try:
        resolved = get_current_user_optional(_request_with_token(token), db)
        assert resolved is not None and resolved.id == user.id
    finally:
        db.close()
