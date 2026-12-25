from __future__ import annotations

import hashlib
import os
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

from fastapi import HTTPException, Request, Response, status
from jose import JWTError, jwt
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend import auth, config, models_db


SESSION_COOKIE_NAME = "dublajlab_session"
UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
# However often the app renews a session, the user signs in again after this.
MOBILE_SESSION_MAX_AGE = timedelta(days=180)


def cookie_only_enabled() -> bool:
    return os.getenv("AUTH_COOKIE_ONLY", "false").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }


def session_cookie_enabled() -> bool:
    return cookie_only_enabled() or os.getenv(
        "AUTH_SESSION_COOKIE_ENABLED", "false"
    ).strip().lower() in {"1", "true", "yes", "on"}


def set_session_cookie(response: Response, token: str) -> None:
    if not session_cookie_enabled():
        return
    response.set_cookie(
        SESSION_COOKIE_NAME,
        token,
        max_age=auth.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        httponly=True,
        secure=config.app_environment() == "production",
        samesite="lax",
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        SESSION_COOKIE_NAME,
        httponly=True,
        secure=config.app_environment() == "production",
        samesite="lax",
        path="/",
    )


def _origin(value: str | None) -> str | None:
    if not value:
        return None
    parsed = urlsplit(value.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return None
    return f"{parsed.scheme}://{parsed.netloc}".lower()


def enforce_cookie_csrf(request: Request) -> None:
    """Reject unsafe cookie-authenticated requests from untrusted sites.

    The session cookie is SameSite=Lax, and this Origin/Sec-Fetch-Site check is a
    second layer for state-changing requests. Bearer clients are not affected.
    """

    if request.method.upper() not in UNSAFE_METHODS:
        return

    origin = _origin(request.headers.get("origin"))
    allowed = {_origin(value) for value in config.allowed_origins()}
    allowed.discard(None)
    if origin in allowed:
        return

    if not origin and request.headers.get("sec-fetch-site", "").lower() in {
        "same-origin",
        "same-site",
    }:
        return

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Oturum isteğinin kaynağı doğrulanamadı.",
    )


def resolve_session_token(request: Request, bearer_token: str | None) -> str | None:
    if bearer_token:
        return bearer_token
    cookie_token = request.cookies.get(SESSION_COOKIE_NAME)
    if cookie_token:
        enforce_cookie_csrf(request)
    return cookie_token


def decode_session_token(token: str | None) -> dict | None:
    if not token:
        return None
    try:
        return jwt.decode(token, auth.SECRET_KEY, algorithms=[auth.ALGORITHM])
    except JWTError:
        return None


def session_id(claims: dict) -> str:
    """The session a token belongs to; the short admin token names its parent."""
    value = claims.get("sid") or claims.get("jti")
    if value:
        return str(value)
    # Tokens issued before sessions had a name.
    legacy = f"{claims.get('sub')}:{claims.get('iat')}:{claims.get('exp')}"
    return hashlib.sha256(legacy.encode("utf-8")).hexdigest()


def load_session(db: Session, token: str | None) -> tuple[models_db.User, dict] | None:
    """The user and claims of a session that is still valid, otherwise None."""
    claims = decode_session_token(token)
    if not claims or not claims.get("sub"):
        return None
    user = db.query(models_db.User).filter(models_db.User.id == claims["sub"]).first()
    if user is None or not user.is_active:
        return None
    if auth.token_predates(claims, user.password_changed_at) or auth.token_predates(
        claims, user.sessions_revoked_at
    ):
        return None
    if db.get(models_db.RevokedSession, session_id(claims)) is not None:
        return None
    return user, claims


def create_session_token(user: models_db.User, *, mobile: bool = False) -> str:
    claims = {"sub": str(user.id)}
    minutes = auth.ACCESS_TOKEN_EXPIRE_MINUTES
    if mobile:
        claims["client"] = "mobile"
        minutes = auth.MOBILE_TOKEN_EXPIRE_MINUTES
    return auth.create_access_token(claims, timedelta(minutes=minutes))


def renew_mobile_token(claims: dict) -> tuple[str, int] | None:
    """A later expiry for the same session, or None when it may not be renewed.

    Name and start time stay the same, so logout, "log out everywhere" and a
    password change also end every renewed copy.
    """
    if claims.get("client") != "mobile" or not claims.get("jti"):
        return None
    now = datetime.now(timezone.utc)
    started = datetime.fromtimestamp(float(claims["iat"]), timezone.utc)
    lifetime = min(
        timedelta(minutes=auth.MOBILE_TOKEN_EXPIRE_MINUTES),
        started + MOBILE_SESSION_MAX_AGE - now,
    )
    if lifetime <= timedelta(0):
        return None
    kept = {key: claims[key] for key in ("sub", "client", "jti", "iat")}
    return auth.create_access_token(kept, lifetime), int(lifetime.total_seconds())


def revoke_session(db: Session, token: str | None) -> None:
    """End the session of this token; an expired or unknown token needs nothing."""
    claims = decode_session_token(token)
    if not claims:
        return
    key = session_id(claims)
    if db.get(models_db.RevokedSession, key) is not None:
        return
    # A copy renewed moments ago may live for a full mobile lifetime.
    longest = max(auth.ACCESS_TOKEN_EXPIRE_MINUTES, auth.MOBILE_TOKEN_EXPIRE_MINUTES)
    db.add(models_db.RevokedSession(
        session_id=key,
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=longest, days=1),
    ))
    try:
        db.commit()
    except IntegrityError:
        # The same logout arrived twice at once; the session is ended either way.
        db.rollback()


def delete_expired_revocations(db: Session) -> int:
    deleted = db.query(models_db.RevokedSession).filter(
        models_db.RevokedSession.expires_at <= datetime.now(timezone.utc)
    ).delete(synchronize_session=False)
    db.commit()
    return deleted
