"""Dub of the week: chosen from last week's activity, or by hand by an admin."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend import models_db


TURKEY = timezone(timedelta(hours=3))

LIKE_POINTS = 3
COMMENTER_POINTS = 2
# Views are a running total that anyone can raise, so they only nudge the result.
VIEWS_PER_POINT = 10
MAX_VIEW_POINTS = 5
# One friend is not a community: at least two other people must have reacted.
MIN_PEOPLE = 2


@dataclass(frozen=True)
class Week:
    start: date

    @property
    def end(self) -> date:
        """Last day (Sunday)."""
        return self.start + timedelta(days=6)

    @property
    def starts_at(self) -> datetime:
        return datetime.combine(self.start, time.min, TURKEY).astimezone(timezone.utc)

    @property
    def ends_at(self) -> datetime:
        return self.starts_at + timedelta(days=7)


def current_week(now: datetime | None = None) -> Week:
    today = (now or datetime.now(timezone.utc)).astimezone(TURKEY).date()
    return Week(today - timedelta(days=today.weekday()))


def is_public(db: Session, project: models_db.DubbingProject) -> bool:
    """Anyone may open it: published, not hidden, and the owner's account is not closed."""
    return (
        project.visibility == "public"
        and project.status == "completed"
        and project.moderation_status == "visible"
        and db.query(models_db.User.id).filter(
            models_db.User.id == project.user_id, models_db.User.is_active.isnot(True)
        ).first() is None
    )


def visible_dubs(
    db: Session,
    *,
    available_until: datetime | None = None,
    without_users: frozenset[str] = frozenset(),
):
    """Public, finished, not hidden, owner not disabled, and with a file that has not expired."""

    until = available_until or datetime.now(timezone.utc)
    playable = db.query(models_db.DubbingExport.id).filter(
        models_db.DubbingExport.project_id == models_db.DubbingProject.id,
        or_(
            models_db.DubbingExport.retention_expires_at.is_(None),
            models_db.DubbingExport.retention_expires_at > until,
        ),
    ).exists()
    query = db.query(models_db.DubbingProject, models_db.User).join(
        models_db.User, models_db.DubbingProject.user_id == models_db.User.id
    ).filter(
        models_db.DubbingProject.visibility == "public",
        models_db.DubbingProject.status == "completed",
        models_db.DubbingProject.moderation_status == "visible",
        models_db.User.is_active.is_(True),
        playable,
    )
    return query.filter(models_db.User.id.notin_(without_users)) if without_users else query


def pick_winner(db: Session, week: Week, exclude: frozenset[str] = frozenset()) -> str | None:
    """Best dub by the week before `week`. The owner's own reactions do not count."""

    since, until = week.starts_at - timedelta(days=7), week.starts_at
    people: dict[str, set[str]] = {}
    points: dict[str, int] = {}
    for model, weight, extra in (
        (models_db.DubbingLike, LIKE_POINTS, ()),
        (models_db.DubbingComment, COMMENTER_POINTS, (models_db.DubbingComment.status == "visible",)),
    ):
        rows = db.query(model.project_id, model.user_id).join(
            models_db.DubbingProject, models_db.DubbingProject.id == model.project_id
        ).filter(
            model.created_at >= since,
            model.created_at < until,
            model.user_id != models_db.DubbingProject.user_id,
            *extra,
        ).distinct()
        for project_id, user_id in rows:
            people.setdefault(project_id, set()).add(user_id)
            points[project_id] = points.get(project_id, 0) + weight

    eligible = [
        project_id for project_id, users in people.items()
        if len(users) >= MIN_PEOPLE and project_id not in exclude
    ]
    if not eligible:
        return None
    candidates = visible_dubs(db, available_until=week.ends_at).filter(
        models_db.DubbingProject.id.in_(eligible)
    ).order_by(models_db.DubbingProject.created_at.desc()).all()
    if not candidates:
        return None

    def score(project: models_db.DubbingProject) -> int:
        return points[project.id] + min(project.view_count // VIEWS_PER_POINT, MAX_VIEW_POINTS)

    return max((project for project, _ in candidates), key=score).id


def get_selection(db: Session, week: Week) -> models_db.WeeklyDub | None:
    """This week's dub. It is stored, so the winner does not change during the week."""

    row = db.get(models_db.WeeklyDub, week.start)
    if row and visible_dubs(db).filter(models_db.DubbingProject.id == row.project_id).first():
        return row
    winner = pick_winner(db, week)
    if winner is None:
        return None
    try:
        return store_selection(db, week, winner, source="auto")
    except IntegrityError:
        # Two first visitors of the week raced; the other one stored the same winner.
        db.rollback()
        return db.get(models_db.WeeklyDub, week.start)


MAX_REPLACEMENT_TRIES = 5


def replace_unplayable(
    db: Session, week: Week, broken_id: str, playable: Callable[[str], bool]
) -> models_db.WeeklyDub | None:
    """The stored automatic pick can no longer be played (file gone): pick the next best one.

    Without this the page would say "not chosen yet" for the rest of the week.
    Only a playable dub is stored, so two broken dubs cannot replace each other
    on every visit. An admin's choice is never replaced here.
    """

    tried = {broken_id}
    for _ in range(MAX_REPLACEMENT_TRIES):
        winner = pick_winner(db, week, exclude=frozenset(tried))
        if winner is None:
            return None
        if playable(winner):
            return store_selection(db, week, winner, source="auto")
        tried.add(winner)
    return None


def store_selection(
    db: Session, week: Week, project_id: str, *, source: str, selected_by: str | None = None
) -> models_db.WeeklyDub:
    row = db.get(models_db.WeeklyDub, week.start)
    if row is None:
        row = models_db.WeeklyDub(week_start=week.start)
        db.add(row)
    row.project_id, row.source, row.selected_by = project_id, source, selected_by
    db.commit()
    return row


def comment_summaries(
    db: Session, project_ids: list[str], without_users: frozenset[str] = frozenset()
) -> tuple[dict[str, int], dict[str, tuple[models_db.DubbingComment, str, int]]]:
    """Visible comment count and the most liked comment (newest on a tie) per dub."""

    likes = db.query(
        models_db.CommentLike.comment_id, func.count().label("likes")
    ).group_by(models_db.CommentLike.comment_id).subquery()
    like_count = func.coalesce(likes.c.likes, 0)
    ranked = db.query(
        models_db.DubbingComment.id.label("id"),
        like_count.label("likes"),
        func.count().over(partition_by=models_db.DubbingComment.project_id).label("total"),
        func.row_number().over(
            partition_by=models_db.DubbingComment.project_id,
            order_by=(like_count.desc(), models_db.DubbingComment.created_at.desc()),
        ).label("rank"),
    ).join(
        models_db.User, models_db.User.id == models_db.DubbingComment.user_id
    ).outerjoin(likes, likes.c.comment_id == models_db.DubbingComment.id).filter(
        models_db.DubbingComment.project_id.in_(project_ids),
        models_db.DubbingComment.status == "visible",
        models_db.User.is_active.is_(True),
        models_db.User.id.notin_(without_users),
    ).subquery()
    counts: dict[str, int] = {}
    top: dict[str, tuple[models_db.DubbingComment, str, int]] = {}
    rows = db.query(
        models_db.DubbingComment, models_db.User.display_name, ranked.c.likes, ranked.c.total
    ).join(ranked, ranked.c.id == models_db.DubbingComment.id).join(
        models_db.User, models_db.User.id == models_db.DubbingComment.user_id
    ).filter(ranked.c.rank == 1)
    for comment, name, comment_likes, total in rows:
        counts[comment.project_id] = total
        top[comment.project_id] = (comment, name, comment_likes)
    return counts, top
