import asyncio

from fastapi.testclient import TestClient

import backend.main as main
from backend.services.cleanup_service import CleanupResult, run_periodic_cleanup


class FakeCleaner:
    def __init__(self) -> None:
        self.hours: list[int] = []

    def cleanup_old_files(self, older_than_hours: int) -> CleanupResult:
        self.hours.append(older_than_hours)
        if len(self.hours) == 1:
            raise RuntimeError("object storage unavailable")
        return CleanupResult(1, 1024, older_than_hours)


def test_cleanup_repeats_and_survives_a_failed_run(monkeypatch):
    monkeypatch.setenv("PUBLIC_DEMO_MODE", "true")
    monkeypatch.setenv("DEMO_MEDIA_TTL_HOURS", "6")
    cleaner = FakeCleaner()

    async def scenario() -> None:
        task = asyncio.create_task(
            run_periodic_cleanup(cleaner, start_delay=0, interval=0.01)
        )
        for _ in range(500):
            if len(cleaner.hours) >= 3:
                break
            await asyncio.sleep(0.01)
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)

    asyncio.run(scenario())
    assert len(cleaner.hours) >= 3
    assert set(cleaner.hours) == {6}


def test_cleanup_is_scheduled_only_in_production(monkeypatch):
    started: list[str] = []

    async def fake_cleanup() -> None:
        started.append("run")
        await asyncio.Event().wait()

    monkeypatch.setattr(main, "run_periodic_cleanup", fake_cleanup)
    for environment, expected in (("development", []), ("production", ["run"])):
        monkeypatch.setattr(main, "app_environment", lambda value=environment: value)
        with TestClient(main.app) as client:
            client.get("/api/health")
        assert started == expected
