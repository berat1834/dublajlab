import asyncio
from datetime import datetime, timedelta, timezone

import pytest

from backend import models_db
from backend.services import backup_watch_service as watch
from backend.tests.conftest import TestingSessionLocal

NOW = datetime(2026, 12, 25, 6, 0, tzinfo=timezone.utc)


@pytest.fixture
def mails(monkeypatch):
    sent = []
    monkeypatch.setenv("MODERATION_ALERT_EMAIL", "owner@example.test")
    monkeypatch.setattr(watch, "deliver_email", lambda **mail: sent.append(mail))
    return sent


@pytest.fixture
def db():
    session = TestingSessionLocal()
    session.query(models_db.BackupStatus).delete()
    session.commit()
    yield session
    session.rollback()
    session.query(models_db.BackupStatus).delete()
    session.commit()
    session.close()


def _last_success(db, hours_ago):
    db.add(models_db.BackupStatus(id=1, last_success_at=NOW - timedelta(hours=hours_ago)))
    db.commit()


def test_no_mail_while_backups_are_on_time(db, mails):
    assert watch.check_backup(db, NOW) is False  # table still empty
    _last_success(db, 25)
    assert watch.check_backup(db, NOW) is False
    assert mails == []


def test_missed_backup_is_reported_once_a_day_until_it_works_again(db, mails):
    _last_success(db, 27)
    assert watch.check_backup(db, NOW) is True
    assert watch.check_backup(db, NOW + timedelta(hours=1)) is False
    assert watch.check_backup(db, NOW + timedelta(hours=24)) is True
    assert len(mails) == 2
    assert mails[0]["recipient"] == "owner@example.test"
    assert "24.12.2026 06:00" in mails[0]["text_content"]  # Turkish time

    db.get(models_db.BackupStatus, 1).last_success_at = NOW + timedelta(hours=47)
    db.commit()
    assert watch.check_backup(db, NOW + timedelta(hours=48)) is False


def test_undelivered_mail_is_tried_again(db, mails, monkeypatch):
    _last_success(db, 30)

    def fail(**_mail):
        raise OSError("mail service down")

    monkeypatch.setattr(watch, "deliver_email", fail)
    with pytest.raises(OSError):
        watch.check_backup(db, NOW)
    monkeypatch.setattr(watch, "deliver_email", lambda **mail: mails.append(mail))
    assert watch.check_backup(db, NOW + timedelta(minutes=15)) is True


@pytest.mark.asyncio
async def test_watch_survives_errors(monkeypatch):
    calls = []

    def broken():
        calls.append(1)
        raise RuntimeError("database away")

    monkeypatch.setattr(watch, "_check_once", broken)
    task = asyncio.create_task(watch.run_backup_watch(start_delay=0, interval=0.01))
    await asyncio.sleep(0.2)
    task.cancel()
    assert len(calls) > 1
