"""Tells the owner by e-mail when the nightly database backup did not happen.

ops/db-backup writes the time of each success into `backup_status`. Watching for the
missing success, not for an error, also covers a backup job that never started.
"""
import asyncio
import logging
from datetime import datetime, timedelta, timezone

import httpx
from sqlalchemy.orm import Session

from backend import config, models_db
from backend.database import SessionLocal
from backend.services.email_verification_service import (
    EmailDeliveryConfigurationError,
    deliver_email,
)

logger = logging.getLogger(__name__)

# The backup runs every 24 hours; two more hours cover a late start.
MAX_BACKUP_AGE = timedelta(hours=26)
ALERT_PAUSE = timedelta(hours=23)
CHECK_START_DELAY_SECONDS = 120
CHECK_INTERVAL_SECONDS = 900
TURKEY = timezone(timedelta(hours=3))


def _aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def check_backup(db: Session, now: datetime | None = None) -> bool:
    """Sends at most one alert a day while the backup is missing. True if one was sent."""

    now = now or datetime.now(timezone.utc)
    status = db.get(models_db.BackupStatus, 1)
    if status is None or now - _aware(status.last_success_at) <= MAX_BACKUP_AGE:
        return False
    if status.last_alert_at and now - _aware(status.last_alert_at) < ALERT_PAUSE:
        return False

    last_success = _aware(status.last_success_at).astimezone(TURKEY).strftime("%d.%m.%Y %H:%M")
    logger.error("The nightly database backup is missing. Last success: %s", last_success)
    recipient = config.moderation_alert_email()
    if not recipient:
        return False
    steps = [
        "Railway'de db-backup servisini aç.",
        "Cron Runs sekmesinde son çalışmaya bak. Kırmızıysa Logs'ta nedeni yazar.",
        "Run now ile yedeği elle başlat.",
    ]
    intro = (
        f"DublajLab veritabanının gecelik yedeği alınamadı. Son başarılı yedek: {last_success}. "
        "Site çalışmaya devam ediyor."
    )
    outro = "Yedek yeniden alınana kadar bu e-posta günde bir kez gelir."
    deliver_email(
        recipient=recipient,
        subject="DublajLab: gecelik yedek alınamadı",
        text_content="\n\n".join(
            [intro, "Ne yapmalısın?\n" + "\n".join(f"{i}. {s}" for i, s in enumerate(steps, 1)), outro]
        ),
        html_content=(
            f"<html><body><p>{intro}</p><p><b>Ne yapmalısın?</b></p><ol>"
            + "".join(f"<li>{step}</li>" for step in steps)
            + f"</ol><p>{outro}</p></body></html>"
        ),
    )
    # Only after the mail left: a failed delivery is tried again at the next check.
    status.last_alert_at = now
    db.commit()
    return True


def _check_once() -> None:
    db = SessionLocal()
    try:
        check_backup(db)
    finally:
        db.close()


async def run_backup_watch(
    *, start_delay: float = CHECK_START_DELAY_SECONDS, interval: float = CHECK_INTERVAL_SECONDS
) -> None:
    await asyncio.sleep(start_delay)
    while True:
        try:
            await asyncio.to_thread(_check_once)
        except (EmailDeliveryConfigurationError, OSError, httpx.HTTPError) as exc:
            logger.warning("Backup alert e-mail failed: %s", type(exc).__name__)
        except Exception:
            logger.exception("Backup check failed; it will be retried.")
        await asyncio.sleep(interval)
