import os
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base
from sqlalchemy.orm import sessionmaker

from backend.config import database_url

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
db_path = os.path.join(BASE_DIR, "data", "dublajlab.db")
SQLALCHEMY_DATABASE_URL = database_url(default=f"sqlite:///{db_path}")
if SQLALCHEMY_DATABASE_URL == f"sqlite:///{db_path}":
    os.makedirs(os.path.dirname(db_path), exist_ok=True)

# check_same_thread=False is needed only for SQLite
connect_args = {"check_same_thread": False} if SQLALCHEMY_DATABASE_URL.startswith("sqlite") else {}

# pool_pre_ping replaces pooled connections that died while the database
# restarted (e.g. a platform security patch) instead of failing a request.
engine = create_engine(
    SQLALCHEMY_DATABASE_URL, connect_args=connect_args, pool_pre_ping=True
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
