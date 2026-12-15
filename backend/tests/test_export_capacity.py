from __future__ import annotations

import asyncio
from collections.abc import Iterator
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from backend.main import app
from backend.models import JobStatus
from backend.routers import jobs as jobs_router
from backend.services.job_service import (
    EXPORT_CAPACITY_ERROR,
    EXPORT_WAITING_MESSAGE,
    DubbingJobService,
    ExportSlots,
    JobRegistry,
)
from backend.services.rate_limit_service import (
    enforce_user_export_limit,
    export_rate_limiter,
)


client = TestClient(app)


@pytest.fixture(autouse=True)
def reset_export_limits() -> Iterator[None]:
    asyncio.run(export_rate_limiter.reset())
    yield
    asyncio.run(export_rate_limiter.reset())


@pytest.fixture()
def subtitle_job_dependencies(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> list[str]:
    service = jobs_router.dubbing_job_service
    video_path = tmp_path / "input.mp4"
    video_path.write_bytes(b"video")
    started: list[str] = []

    async def record_start(job_id: str, *_args, **_kwargs) -> None:
        started.append(job_id)
        # A finished dub keeps its daily use; only failed ones give it back.
        await jobs_router.job_registry.complete(job_id, str(uuid4()))

    monkeypatch.setattr(service.ffmpeg_service, "ensure_available", lambda: None)
    monkeypatch.setattr(service.storage_service, "get_video_path", lambda _id: video_path)
    monkeypatch.setattr(
        service.storage_service,
        "get_video_metadata",
        lambda _id: {
            "duration_seconds": 6.0,
            "has_audio": True,
            "original_filename": "ornek.mp4",
        },
    )
    monkeypatch.setattr(service, "run_recording_job", record_start)
    return started


def _subtitle_payload() -> dict[str, object]:
    return {
        "video_id": str(uuid4()),
        "timeline": [{"id": "line-1", "start": 0.5, "end": 2.0, "text": "Merhaba"}],
        "mute_original_audio": False,
    }


def _user(tier: str = "free", role: str = "user") -> SimpleNamespace:
    return SimpleNamespace(
        id=str(uuid4()),
        role=role,
        membership_tier=tier,
        membership_expires_at=(
            datetime.now(timezone.utc) + timedelta(days=30) if tier == "vip" else None
        ),
    )


def test_export_slots_limit_concurrency_and_report_waiting(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("MAX_CONCURRENT_EXPORTS", "2")
    slots = ExportSlots()
    active = 0
    peak = 0
    waited: list[int] = []

    async def export(index: int) -> None:
        nonlocal active, peak

        async def on_wait() -> None:
            waited.append(index)

        async with slots.slot(on_wait):
            active += 1
            peak = max(peak, active)
            await asyncio.sleep(0.01)
            active -= 1

    async def scenario() -> None:
        await asyncio.gather(*(export(index) for index in range(5)))

    asyncio.run(scenario())

    assert peak == 2
    assert sorted(waited) == [2, 3, 4]
    assert slots.running == 0
    assert slots.waiting == 0


def test_export_slots_reject_new_work_when_queue_is_full(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("MAX_CONCURRENT_EXPORTS", "1")
    monkeypatch.setenv("MAX_PENDING_EXPORTS", "2")
    slots = ExportSlots()

    async def scenario() -> list[bool]:
        release = asyncio.Event()
        observed: list[bool] = [slots.has_capacity()]

        async def hold() -> None:
            async with slots.slot():
                await release.wait()

        tasks = [asyncio.create_task(hold()) for _ in range(2)]
        await asyncio.sleep(0)
        observed.append(slots.has_capacity())
        release.set()
        await asyncio.gather(*tasks)
        observed.append(slots.has_capacity())
        return observed

    assert asyncio.run(scenario()) == [True, False, True]


def test_slot_is_released_when_export_fails(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("MAX_CONCURRENT_EXPORTS", "1")
    slots = ExportSlots()

    async def scenario() -> None:
        with pytest.raises(RuntimeError):
            async with slots.slot():
                raise RuntimeError("ffmpeg failed")
        async with slots.slot():
            pass

    asyncio.run(asyncio.wait_for(scenario(), timeout=1))
    assert slots.running == 0


def test_waiting_recording_job_shows_queue_message(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("MAX_CONCURRENT_EXPORTS", "1")
    registry = JobRegistry()
    registry._redis = None
    service = DubbingJobService(registry)
    started: list[str] = []

    async def fake_run(job_id: str, *_args, **_kwargs) -> None:
        started.append(job_id)

    monkeypatch.setattr(service, "_run_recording_job", fake_run)

    async def scenario() -> tuple[str, str]:
        job = await registry.create()
        release = asyncio.Event()

        async def occupy() -> None:
            async with service.export_slots.slot():
                await release.wait()

        blocker = asyncio.create_task(occupy())
        await asyncio.sleep(0)
        waiting = asyncio.create_task(
            service.run_recording_job(job.job_id, str(uuid4()), [], [], True, False)
        )
        await asyncio.sleep(0.01)
        waiting_job = await registry.get(job.job_id)
        assert waiting_job is not None
        assert waiting_job.status == JobStatus.QUEUED
        release.set()
        await asyncio.gather(blocker, waiting)
        return waiting_job.message, job.job_id

    message, job_id = asyncio.run(scenario())

    assert message == EXPORT_WAITING_MESSAGE
    assert started == [job_id]


def test_export_endpoint_returns_503_without_consuming_quota(
    monkeypatch: pytest.MonkeyPatch,
    subtitle_job_dependencies: list[str],
    auth_headers_factory,
) -> None:
    monkeypatch.setenv("USER_DAILY_EXPORT_LIMIT", "1")
    headers = auth_headers_factory()
    service = jobs_router.dubbing_job_service

    monkeypatch.setattr(service, "has_export_capacity", lambda: False)
    busy = client.post("/api/jobs/dubbing-subtitles", json=_subtitle_payload(), headers=headers)

    monkeypatch.setattr(service, "has_export_capacity", lambda: True)
    accepted = client.post("/api/jobs/dubbing-subtitles", json=_subtitle_payload(), headers=headers)

    assert busy.status_code == 503
    assert busy.json()["detail"] == EXPORT_CAPACITY_ERROR
    assert busy.headers["retry-after"] == "60"
    assert accepted.status_code == 202
    assert len(subtitle_job_dependencies) == 1


def test_signed_in_free_user_has_daily_export_limit(
    monkeypatch: pytest.MonkeyPatch,
    subtitle_job_dependencies: list[str],
    auth_headers_factory,
) -> None:
    monkeypatch.setenv("USER_DAILY_EXPORT_LIMIT", "2")
    headers = auth_headers_factory()
    other_headers = auth_headers_factory()

    responses = [
        client.post("/api/jobs/dubbing-subtitles", json=_subtitle_payload(), headers=headers)
        for _ in range(3)
    ]
    other = client.post(
        "/api/jobs/dubbing-subtitles",
        json=_subtitle_payload(),
        headers=other_headers,
    )

    assert [response.status_code for response in responses] == [202, 202, 429]
    assert "günde 2" in responses[2].json()["detail"]
    assert int(responses[2].headers["retry-after"]) > 0
    assert other.status_code == 202
    assert len(subtitle_job_dependencies) == 3


@pytest.mark.parametrize(
    "user",
    [_user(tier="vip"), _user(role="admin")],
    ids=["vip", "admin"],
)
def test_vip_and_admin_accounts_have_no_daily_export_limit(
    monkeypatch: pytest.MonkeyPatch,
    user: SimpleNamespace,
) -> None:
    monkeypatch.setenv("USER_DAILY_EXPORT_LIMIT", "1")

    async def scenario() -> None:
        for _ in range(3):
            await enforce_user_export_limit(user)

    asyncio.run(scenario())


def test_expired_vip_falls_back_to_free_daily_limit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("USER_DAILY_EXPORT_LIMIT", "1")
    user = _user(tier="vip")
    user.membership_expires_at = datetime.now(timezone.utc) - timedelta(days=1)

    async def scenario() -> None:
        await enforce_user_export_limit(user)
        with pytest.raises(HTTPException) as exc_info:
            await enforce_user_export_limit(user)
        assert exc_info.value.status_code == 429

    asyncio.run(scenario())
