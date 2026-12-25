from datetime import datetime, timedelta, timezone
from typing import Optional
from passlib.context import CryptContext
from jose import JWTError, jwt
import uuid
from backend import config

SECRET_KEY = config.get_jwt_secret()
ALGORITHM = config.get_jwt_algorithm()
ACCESS_TOKEN_EXPIRE_MINUTES = config.get_jwt_expire_minutes()
MOBILE_TOKEN_EXPIRE_MINUTES = config.get_mobile_jwt_expire_minutes()

# bcrypt_sha256 removes bcrypt's 72-byte input limit for new passwords while
# keeping existing bcrypt hashes verifiable during the gradual migration.
pwd_context = CryptContext(schemes=["bcrypt_sha256", "bcrypt"], deprecated="auto")

def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)

def get_password_hash(password: str) -> str:
    return pwd_context.hash(password)

def create_access_token(data: dict, expires_delta: Optional[timedelta] = None):
    to_encode = data.copy()
    issued_at = datetime.now(timezone.utc)
    if expires_delta:
        expire = issued_at + expires_delta
    else:
        expire = issued_at + timedelta(minutes=15)
    # `iat` is the start of the session: older ones are refused after a password
    # change or "log out everywhere". `jti` names the session, so logout can end it.
    to_encode.setdefault("iat", issued_at.timestamp())
    to_encode.setdefault("jti", uuid.uuid4().hex)
    to_encode["exp"] = expire
    encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
    return encoded_jwt


def token_predates(payload: dict, moment) -> bool:
    """Return True when the session was started before the given moment."""

    if moment is None:
        return False
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    issued_at = payload.get("iat")
    if not isinstance(issued_at, (int, float)):
        return True
    return float(issued_at) < moment.timestamp()
