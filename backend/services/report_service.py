"""Moderation helpers for content reports: snapshots of the reported dub and the alert e-mail."""

from __future__ import annotations

import html
import logging
from datetime import datetime, timezone

import httpx
from sqlalchemy.orm import Session

from backend import config, models_db
from backend.services.email_verification_service import (
    EmailDeliveryConfigurationError,
    deliver_email,
)
from backend.services.rate_limit_service import export_rate_limiter


logger = logging.getLogger(__name__)

# The mail provider's daily quota is shared with sign-up and password e-mails.
ALERTS_PER_PROJECT_PER_DAY = 1
ALERTS_PER_DAY = 20

REASON_LABELS = {
    "copyright": "Telif hakkı",
    "inappropriate": "Uygunsuz içerik",
    "misleading": "Yanıltıcı içerik",
    "personal_data": "Kişisel veri",
    "other": "Diğer",
}


def owner_name(db: Session, project: models_db.DubbingProject) -> str | None:
    if not project.user_id:
        return None
    return db.query(models_db.User.display_name).filter(
        models_db.User.id == project.user_id
    ).scalar()


def fill_snapshot(db: Session, project: models_db.DubbingProject) -> None:
    """Stores title and owner on reports made before those columns existed."""

    db.query(models_db.ContentReport).filter(
        models_db.ContentReport.project_id == project.id,
        models_db.ContentReport.project_title.is_(None),
    ).update(
        {"project_title": project.title, "project_owner_name": owner_name(db, project)},
        synchronize_session=False,
    )


def mark_content_deleted(
    db: Session, project: models_db.DubbingProject, *, owner_leaving: bool
) -> None:
    """Reports outlive the dub, so deleting it cannot erase the moderation record."""

    fill_snapshot(db, project)
    values: dict = {"content_deleted_at": datetime.now(timezone.utc)}
    if owner_leaving:
        # A deleted account must not leave its display name behind.
        values["project_owner_name"] = None
    db.query(models_db.ContentReport).filter(
        models_db.ContentReport.project_id == project.id
    ).update(values, synchronize_session=False)


async def alert_allowed(target_id: str) -> bool:
    """One alert per reported dub, comment or user and day, plus a daily total, so reports cannot flood the inbox."""

    if not config.moderation_alert_email():
        return False
    per_project = await export_rate_limiter.consume(
        f"project:{target_id}", ALERTS_PER_PROJECT_PER_DAY, namespace="reportmail"
    )
    if not per_project.allowed:
        return False
    total = await export_rate_limiter.consume(
        "all", ALERTS_PER_DAY, namespace="reportmail"
    )
    return total.allowed


TARGET_LABELS = {"dub": "Dublaj", "comment": "Yorum", "user": "Kullanıcı", "ai_result": "AI sesi"}


def forget_user(db: Session, user_id: str) -> None:
    """A deleted account leaves no name or id behind in the moderation record."""
    db.query(models_db.ContentReport).filter(
        models_db.ContentReport.reported_user_id == user_id
    ).update({"reported_user_id": None, "reported_user_name": None}, synchronize_session=False)


def forget_reporter(db: Session, user_id: str) -> None:
    """Decisions already taken stay (they are the way to undo them), without the reporter or their words."""
    mine = db.query(models_db.ContentReport).filter(
        models_db.ContentReport.reporter_user_id == user_id
    )
    mine.filter(models_db.ContentReport.status != "action_taken").delete(synchronize_session=False)
    mine.update({"reporter_user_id": None, "details": None}, synchronize_session=False)


def send_report_alert(
    *, title: str, reason: str, details: str | None, target_type: str = "dub"
) -> None:
    """Runs after the response; a mail problem never affects the reporter."""

    recipient = config.moderation_alert_email()
    if not recipient:
        return
    label = REASON_LABELS.get(reason, reason)
    panel_url = f"{config.frontend_url()}/admin/moderasyon"
    note = details or "-"
    target = TARGET_LABELS.get(target_type, "Dublaj")
    text_content = (
        "Yeni bir içerik bildirimi var.\n\n"
        f"Bildirilen: {target}\nVideo: {title}\nSebep: {label}\nAçıklama: {note}\n\n"
        f"İncelemek için: {panel_url}\n\n"
        "Aynı içerik için günde yalnızca bir e-posta gönderilir."
    )
    html_content = (
        "<html><body><p>Yeni bir içerik bildirimi var.</p>"
        f"<p><b>Bildirilen:</b> {target}<br><b>Video:</b> {html.escape(title)}<br>"
        f"<b>Sebep:</b> {html.escape(label)}<br>"
        f"<b>Açıklama:</b> {html.escape(note)}</p>"
        f'<p><a href="{html.escape(panel_url, quote=True)}">Moderasyon panelini aç</a></p>'
        "<p>Aynı içerik için günde yalnızca bir e-posta gönderilir.</p></body></html>"
    )
    try:
        deliver_email(
            recipient=recipient,
            subject="DublajLab: yeni içerik bildirimi",
            text_content=text_content,
            html_content=html_content,
        )
    except (EmailDeliveryConfigurationError, OSError, httpx.HTTPError) as exc:
        logger.warning("Report alert e-mail failed: %s", type(exc).__name__)
