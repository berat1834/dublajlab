from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.models import VoiceStyle
from backend.routers import jobs as jobs_router
from backend.services import tts_service as tts_module
from backend.services.rate_limit_service import export_rate_limiter
from backend.services.tts_service import TTSService
from backend.services.voice_budget import VoiceBudget, limited_voice_budget
from backend.services.voice_script import parse_line


client = TestClient(app)


@pytest.fixture()
def ai_jobs(monkeypatch: pytest.MonkeyPatch):
    """Accepts AI jobs without media tools; records the tier and reports `result`."""

    asyncio.run(export_rate_limiter.reset())
    state = {"tiers": [], "fail": False}
    service = jobs_router.dubbing_job_service

    async def fake_run(job_id, _payload, membership_tier="free"):
        state["tiers"].append(membership_tier)
        if state["fail"]:
            await jobs_router.job_registry.fail(job_id, "FFmpeg hatası")
        else:
            await jobs_router.job_registry.complete(job_id, str(uuid4()))

    monkeypatch.setattr(jobs_router, "ensure_media_tools", lambda: None)
    monkeypatch.setattr(jobs_router, "ensure_export_capacity", lambda: None)
    monkeypatch.setattr(service.storage_service, "get_video_path", lambda _id: Path("video.mp4"))
    monkeypatch.setattr(
        service.storage_service, "get_video_metadata",
        lambda _id: {"duration_seconds": 6.0, "original_filename": "a.mp4"},
    )
    monkeypatch.setattr(service, "run_ai_job", fake_run)
    yield state
    asyncio.run(export_rate_limiter.reset())


def _post(headers):
    return client.post(
        "/api/jobs/dubbing-ai",
        headers=headers,
        json={"video_id": str(uuid4()), "text": "Merhaba", "voice_style": "dramatic"},
    )


def test_without_beta_ai_voice_stays_vip_only(ai_jobs, monkeypatch, auth_headers_factory) -> None:
    monkeypatch.setenv("BETA_ACCESS", "false")
    assert _post(auth_headers_factory()).status_code == 403
    assert _post(auth_headers_factory(membership_tier="vip")).status_code == 202


def test_beta_gives_three_ai_dubs_per_day_to_free_accounts(ai_jobs, monkeypatch, auth_headers_factory) -> None:
    monkeypatch.setenv("BETA_ACCESS", "true")
    headers = auth_headers_factory()

    assert [_post(headers).status_code for _ in range(4)] == [202, 202, 202, 429]
    blocked = _post(headers)
    assert "günde 3" in blocked.json()["detail"]
    assert "VIP" not in blocked.json()["detail"]
    # Watermark, 720p and 24 h storage come from the free tier.
    assert ai_jobs["tiers"] == ["free"] * 3
    # Another account has its own quota.
    assert _post(auth_headers_factory()).status_code == 202


def test_beta_does_not_limit_vip_and_needs_login(ai_jobs, monkeypatch, auth_headers_factory) -> None:
    monkeypatch.setenv("BETA_ACCESS", "true")
    vip = auth_headers_factory(membership_tier="vip")
    assert [_post(vip).status_code for _ in range(5)] == [202] * 5
    assert ai_jobs["tiers"] == ["vip"] * 5
    assert _post({}).status_code == 401


def test_failed_dub_gives_the_daily_use_back(ai_jobs, monkeypatch, auth_headers_factory) -> None:
    monkeypatch.setenv("BETA_ACCESS", "true")
    headers = auth_headers_factory()
    ai_jobs["fail"] = True
    assert [_post(headers).status_code for _ in range(4)] == [202] * 4
    ai_jobs["fail"] = False
    assert [_post(headers).status_code for _ in range(4)] == [202, 202, 202, 429]


def test_full_export_quota_does_not_use_up_ai_dubs(ai_jobs, monkeypatch, auth_headers_factory) -> None:
    """A request refused by the export limit must not take one of the 3 AI dubs."""
    monkeypatch.setenv("BETA_ACCESS", "true")
    monkeypatch.setenv("USER_DAILY_EXPORT_LIMIT", "1")
    headers = auth_headers_factory()
    assert [_post(headers).status_code for _ in range(4)] == [202, 429, 429, 429]

    monkeypatch.setenv("USER_DAILY_EXPORT_LIMIT", "10")
    assert [_post(headers).status_code for _ in range(3)] == [202, 202, 429]


@pytest.mark.asyncio
async def test_spent_budget_switches_only_limited_jobs_to_edge(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("ELEVENLABS_API_KEY", "test-key")
    monkeypatch.setenv("ELEVENLABS_MONTHLY_CHAR_LIMIT", "10")
    monkeypatch.setattr(tts_module, "voice_budget", VoiceBudget())

    async def fake_elevenlabs(self, _line, _style, _slot, path: Path) -> None:
        path.write_bytes(b"eleven")

    class Communicator:
        def __init__(self, **_kwargs) -> None:
            pass

        async def save(self, destination: str) -> None:
            Path(destination).write_bytes(b"edge")

    monkeypatch.setattr(TTSService, "_generate_elevenlabs", fake_elevenlabs)
    monkeypatch.setattr(tts_module.edge_tts, "Communicate", Communicator)
    service = TTSService()
    line = parse_line("Merhaba.")  # 8 characters

    with limited_voice_budget():
        first = await service.synthesize_line(line, VoiceStyle.DRAMATIC, tmp_path / "1.mp3")
        second = await service.synthesize_line(line, VoiceStyle.DRAMATIC, tmp_path / "2.mp3")
    vip = await service.synthesize_line(line, VoiceStyle.DRAMATIC, tmp_path / "3.mp3")

    assert (first, second, vip) == ("elevenlabs", "edge", "elevenlabs")


@pytest.mark.asyncio
async def test_budget_starts_again_every_month() -> None:
    now = [datetime(2026, 12, 31, 23, tzinfo=timezone.utc)]
    budget = VoiceBudget(clock=lambda: now[0])
    await budget.add(500)
    assert await budget.used() == 500
    now[0] = datetime(2027, 1, 1, tzinfo=timezone.utc)
    assert await budget.used() == 0


def test_policy_tells_clients_about_the_beta(monkeypatch) -> None:
    monkeypatch.setenv("BETA_ACCESS", "true")
    policy = client.get("/api/system/demo-policy").json()
    assert policy["beta_access"] is True
    assert policy["beta_daily_ai_limit"] == 3
    monkeypatch.delenv("BETA_ACCESS")
    assert client.get("/api/system/demo-policy").json()["beta_access"] is False
