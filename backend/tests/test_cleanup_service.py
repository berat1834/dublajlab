from __future__ import annotations

import os
import time
from pathlib import Path
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock
from uuid import uuid4

import pytest

from backend.services.cleanup_service import CleanupService


def test_cleanup_removes_only_old_runtime_files(
    tmp_path: Path, db_session, monkeypatch
) -> None:
    uploads = tmp_path / "uploads"
    outputs = tmp_path / "outputs"
    uploads.mkdir()
    outputs.mkdir()
    old_file = uploads / "old.mp4"
    fresh_file = outputs / "fresh.mp4"
    hidden_file = uploads / ".gitkeep"
    old_file.write_bytes(b"old-video")
    fresh_file.write_bytes(b"fresh-video")
    hidden_file.write_bytes(b"")
    now = time.time()
    os.utime(old_file, (now - 48 * 3600, now - 48 * 3600))

    import backend.database
    from backend.tests.conftest import TestingSessionLocal
    monkeypatch.setattr(backend.database, "SessionLocal", TestingSessionLocal)

    result = CleanupService((uploads, outputs)).cleanup_old_files(
        older_than_hours=24,
        now=now,
    )

    assert result.deleted_files == 1
    assert result.freed_bytes == len(b"old-video")
    assert not old_file.exists()
    assert fresh_file.exists()
    assert hidden_file.exists()


def test_cleanup_rejects_less_than_one_hour(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="en az 1 saat"):
        CleanupService((tmp_path,)).cleanup_old_files(older_than_hours=0)


def test_cleanup_deletes_expired_remote_object(
    tmp_path: Path,
    db_session,
    monkeypatch,
) -> None:
    from backend.models_db import DubbingExport

    output_id = str(uuid4())
    db_session.add(DubbingExport(
        project_id=str(uuid4()),
        output_video_id=output_id,
        retention_expires_at=datetime.now(timezone.utc) - timedelta(hours=1),
    ))
    db_session.commit()

    provider = MagicMock()
    provider.provider_name = "s3"
    import backend.database
    from backend.tests.conftest import TestingSessionLocal
    monkeypatch.setattr(backend.database, "SessionLocal", TestingSessionLocal)
    monkeypatch.setattr(
        "backend.services.storage_provider.get_storage_provider",
        lambda: provider,
    )

    CleanupService((tmp_path,)).cleanup_old_files(older_than_hours=24)

    provider.delete_file.assert_called_once_with(f"{output_id}.mp4")


def test_cleanup_fails_closed_when_retention_lookup_fails(tmp_path: Path, monkeypatch) -> None:
    old_file = tmp_path / "old.mp4"
    old_file.write_bytes(b"keep until retention can be checked")
    old_time = time.time() - 48 * 3600
    os.utime(old_file, (old_time, old_time))

    import backend.database

    def fail_session():
        raise RuntimeError("database unavailable")

    monkeypatch.setattr(backend.database, "SessionLocal", fail_session)

    with pytest.raises(RuntimeError, match="database unavailable"):
        CleanupService((tmp_path,)).cleanup_old_files(older_than_hours=24)

    assert old_file.exists()


def test_failed_remote_delete_does_not_stop_local_cleanup(tmp_path: Path, db_session, monkeypatch) -> None:
    from backend.models_db import DubbingExport

    db_session.add(DubbingExport(
        project_id=str(uuid4()),
        output_video_id=str(uuid4()),
        retention_expires_at=datetime.now(timezone.utc) - timedelta(hours=1),
    ))
    db_session.add(DubbingExport(
        project_id=str(uuid4()),
        output_video_id=str(uuid4()),
        retention_expires_at=datetime.now(timezone.utc) - timedelta(days=30),
    ))
    db_session.commit()
    old_upload = tmp_path / "old.mp4"
    old_upload.write_bytes(b"old")
    old_time = time.time() - 48 * 3600
    os.utime(old_upload, (old_time, old_time))

    provider = MagicMock(provider_name="s3")
    provider.delete_file.return_value = False  # R2 is having a bad moment
    import backend.database
    from backend.tests.conftest import TestingSessionLocal
    monkeypatch.setattr(backend.database, "SessionLocal", TestingSessionLocal)
    monkeypatch.setattr("backend.services.storage_provider.get_storage_provider", lambda: provider)

    result = CleanupService((tmp_path,)).cleanup_old_files(older_than_hours=24)

    assert result.deleted_files == 1
    assert not old_upload.exists()
    # The export that expired a month ago is no longer asked about every hour.
    assert provider.delete_file.call_count == 1


def test_kept_export_loses_only_its_local_copy_when_r2_has_it(
    tmp_path: Path, db_session, monkeypatch
) -> None:
    from backend.models_db import DubbingExport
    from backend.services import cleanup_service

    outputs = tmp_path / "outputs"
    outputs.mkdir()
    kept_id, missing_id = str(uuid4()), str(uuid4())
    for output_id in (kept_id, missing_id):
        db_session.add(DubbingExport(
            project_id=str(uuid4()),
            output_video_id=output_id,
            retention_expires_at=datetime.now(timezone.utc) + timedelta(days=20),
        ))
        local = outputs / f"{output_id}.mp4"
        local.write_bytes(b"video")
        old_time = time.time() - 48 * 3600
        os.utime(local, (old_time, old_time))
    db_session.commit()

    provider = MagicMock(provider_name="s3")
    provider.file_exists.side_effect = lambda name: name == f"{kept_id}.mp4"
    import backend.database
    from backend.tests.conftest import TestingSessionLocal
    monkeypatch.setattr(backend.database, "SessionLocal", TestingSessionLocal)
    monkeypatch.setattr(cleanup_service, "OUTPUT_DIR", outputs)
    monkeypatch.setattr("backend.services.storage_provider.get_storage_provider", lambda: provider)

    CleanupService((outputs,)).cleanup_old_files(older_than_hours=24)

    assert not (outputs / f"{kept_id}.mp4").exists()
    # Not in R2 (unexpected): the only copy stays.
    assert (outputs / f"{missing_id}.mp4").exists()
    provider.delete_file.assert_not_called()
