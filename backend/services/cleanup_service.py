from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass
from pathlib import Path
from datetime import datetime, timedelta, timezone

from backend.config import (
    AUDIO_DIR,
    METADATA_DIR,
    OUTPUT_DIR,
    RECORDING_DIR,
    SUBTITLE_DIR,
    TEMP_DIR,
    UPLOAD_DIR,
    ensure_media_directories,
    public_demo_policy,
)


logger = logging.getLogger("dublajlab")
# Expired exports are deleted from object storage during this long after expiry.
REMOTE_DELETE_RETRY_WINDOW = timedelta(days=7)

CLEANUP_START_DELAY_SECONDS = 60
CLEANUP_INTERVAL_SECONDS = 3600


@dataclass(frozen=True)
class CleanupResult:
    deleted_files: int
    freed_bytes: int
    older_than_hours: int

    def as_dict(self) -> dict[str, int]:
        return {
            "deleted_files": self.deleted_files,
            "freed_bytes": self.freed_bytes,
            "older_than_hours": self.older_than_hours,
        }


class CleanupService:
    """Deletes only old files from known DublajLab runtime directories."""

    def __init__(self, directories: tuple[Path, ...] | None = None) -> None:
        self.directories = directories or (
            UPLOAD_DIR,
            OUTPUT_DIR,
            TEMP_DIR,
            AUDIO_DIR,
            SUBTITLE_DIR,
            RECORDING_DIR,
            METADATA_DIR,
        )

    def cleanup_old_files(
        self,
        older_than_hours: int = 24,
        *,
        now: float | None = None,
    ) -> CleanupResult:
        if older_than_hours < 1:
            raise ValueError("Temizlik süresi en az 1 saat olmalıdır.")

        ensure_media_directories()
        cutoff = (now if now is not None else time.time()) - older_than_hours * 3600
        deleted_files = 0
        freed_bytes = 0

        # Protect active exports based on retention_expires_at
        from backend.database import SessionLocal
        import backend.models_db as models_db

        db = SessionLocal()
        try:
            now_dt = datetime.now(timezone.utc)
            active_exports = db.query(models_db.DubbingExport.output_video_id).filter(
                (models_db.DubbingExport.retention_expires_at > now_dt) |
                (models_db.DubbingExport.retention_expires_at.is_(None))
            ).all()
            active_output_ids = {e[0] for e in active_exports if e[0]}
            # Only recently expired exports: older ones were already removed (or
            # retried every hour for a week); asking R2 about all of them forever
            # would grow with every dub ever made.
            expired_exports = db.query(models_db.DubbingExport.output_video_id).filter(
                models_db.DubbingExport.retention_expires_at <= now_dt,
                models_db.DubbingExport.retention_expires_at > now_dt - REMOTE_DELETE_RETRY_WINDOW,
            ).all()
            expired_output_ids = {e[0] for e in expired_exports if e[0]}
        finally:
            db.close()

        # Object storage may outlive the local Railway volume. Delete expired
        # remote objects even when their local mirror is already gone.
        from backend.services.storage_provider import get_storage_provider

        provider = get_storage_provider()
        if provider.provider_name == "s3":
            for output_id in expired_output_ids:
                # One failed delete must not stop the cleanup of the local volume;
                # it is tried again in the next run.
                if not provider.delete_file(f"{output_id}.mp4"):
                    logger.error("Expired export could not be removed from object storage: %s", output_id)

        for directory in self.directories:
            if not directory.is_dir():
                continue
            for path in directory.iterdir():
                if path.name.startswith(".") or not path.is_file():
                    continue

                is_output_directory = directory.resolve() == OUTPUT_DIR.resolve()
                is_metadata_directory = directory.resolve() == METADATA_DIR.resolve()
                keep_remote_only = False
                if is_output_directory:
                    file_id = path.stem
                    if file_id in active_output_ids:
                        if provider.provider_name != "s3":
                            continue
                        # R2 holds the kept dub and downloads fall back to it, so the
                        # local copy only fills the small volume: drop it, keep R2.
                        keep_remote_only = True
                elif is_metadata_directory and path.name.startswith("output-"):
                    file_id = path.stem.replace("output-", "")
                    if file_id in active_output_ids:
                        continue

                try:
                    stat = path.stat()
                    if stat.st_mtime >= cutoff:
                        continue
                    if keep_remote_only and not provider.file_exists(path.name):
                        logger.error("Kept export is missing in object storage, local copy stays: %s", path.name)
                        continue
                    if is_output_directory and provider.provider_name == "s3" and not keep_remote_only:
                        file_id = path.stem
                        if file_id not in expired_output_ids and not provider.delete_file(path.name):
                            # Keep the local copy so the next run tries R2 again.
                            logger.error("Old output could not be removed from object storage: %s", path.name)
                            continue
                    path.unlink()
                    deleted_files += 1
                    freed_bytes += stat.st_size
                except FileNotFoundError:
                    # Another request may have removed the same temporary file.
                    continue

        return CleanupResult(
            deleted_files=deleted_files,
            freed_bytes=freed_bytes,
            older_than_hours=older_than_hours,
        )


def default_cleanup_hours() -> int:
    policy = public_demo_policy()
    return policy.media_ttl_hours if policy.enabled else 24


def forget_expired_sessions() -> None:
    """Logged-out sessions whose token has expired no longer need a record."""
    from backend.database import SessionLocal
    from backend.services.session_service import delete_expired_revocations

    with SessionLocal() as db:
        delete_expired_revocations(db)


async def run_periodic_cleanup(
    service: CleanupService | None = None,
    *,
    start_delay: float = CLEANUP_START_DELAY_SECONDS,
    interval: float = CLEANUP_INTERVAL_SECONDS,
) -> None:
    """Keeps the media volume from filling up. A failed run is logged and retried."""
    cleaner = service or CleanupService()
    await asyncio.sleep(start_delay)
    while True:
        try:
            result = await asyncio.to_thread(
                cleaner.cleanup_old_files, default_cleanup_hours()
            )
            # WARNING: INFO lines are not shown in the production log.
            logger.warning(
                "Media cleanup: %s file(s) deleted, %.1f MB freed.",
                result.deleted_files,
                result.freed_bytes / (1024 * 1024),
            )
        except Exception:
            logger.exception("Media cleanup failed; it will be retried.")
        try:
            await asyncio.to_thread(forget_expired_sessions)
        except Exception:
            logger.exception("Session cleanup failed; it will be retried.")
        await asyncio.sleep(interval)
