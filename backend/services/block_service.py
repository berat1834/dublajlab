"""Blocking: the blocker no longer sees the other account's dubs and comments."""

from __future__ import annotations

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend import models_db


def blocked_ids(db: Session, viewer: models_db.User | None) -> frozenset[str]:
    if viewer is None:
        return frozenset()
    return frozenset(
        blocked_id for (blocked_id,) in db.query(models_db.UserBlock.blocked_id).filter(
            models_db.UserBlock.blocker_id == viewer.id
        )
    )


def has_blocked(db: Session, blocker_id: str | None, blocked_id: str) -> bool:
    return bool(blocker_id) and db.get(models_db.UserBlock, (blocker_id, blocked_id)) is not None


def block(db: Session, blocker: models_db.User, blocked_id: str) -> None:
    if blocked_id == blocker.id:
        raise HTTPException(status_code=400, detail="Kendini engelleyemezsin.")
    if db.query(models_db.User.id).filter(models_db.User.id == blocked_id).first() is None:
        raise HTTPException(status_code=404, detail="Bu kullanıcı artık yok.")
    if has_blocked(db, blocker.id, blocked_id):
        return
    db.add(models_db.UserBlock(blocker_id=blocker.id, blocked_id=blocked_id))
    try:
        db.commit()
    except IntegrityError:
        # A double tap: the other request stored the same block.
        db.rollback()


def unblock(db: Session, blocker: models_db.User, blocked_id: str) -> None:
    db.query(models_db.UserBlock).filter(
        models_db.UserBlock.blocker_id == blocker.id,
        models_db.UserBlock.blocked_id == blocked_id,
    ).delete(synchronize_session=False)
    db.commit()


def blocked_users(db: Session, blocker: models_db.User) -> list[tuple[str, str]]:
    return [
        (user_id, name) for user_id, name in db.query(
            models_db.User.id, models_db.User.display_name
        ).join(
            models_db.UserBlock, models_db.UserBlock.blocked_id == models_db.User.id
        ).filter(
            models_db.UserBlock.blocker_id == blocker.id
        ).order_by(models_db.UserBlock.created_at.desc())
    ]


def forget_user(db: Session, user_id: str) -> None:
    """The account is being deleted: its blocks go in both directions."""
    db.query(models_db.UserBlock).filter(
        (models_db.UserBlock.blocker_id == user_id) | (models_db.UserBlock.blocked_id == user_id)
    ).delete(synchronize_session=False)
