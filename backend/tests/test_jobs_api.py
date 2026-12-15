from __future__ import annotations

import asyncio
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from backend import config as app_config
from backend.main import app
from backend.models import JobResponse, JobStatus, ProcessRequest
from backend.routers import jobs as jobs_router
from backend.services.job_service import JobRegistry
from backend.services.lip_sync_service import LipSyncService
from backend.services.tts_service import note_elevenlabs_failure


client = TestClient(app)

def test_redis_jobs_interrupted_by_restart_become_failed() -> None:
    class MemoryRedis:
        def __init__(self) -> None:
            self.values: dict[str, str] = {}

        async def setex(self, key: str, _ttl: int, value: str) -> None:
            self.values[key] = value

        async def get(self, key: str) -> str | None:
            return self.values.get(key)

        async def exists(self, key: str) -> int:
            return int(key in self.values)

        async def delete(self, key: str) -> None:
            self.values.pop(key, None)

        async def scan_iter(self, match: str):
            assert match == "job:*"
            for key in list(self.values):
                if key.startswith("job:"):
                    yield key

    registry = JobRegistry()
    redis_client = MemoryRedis()
    registry._redis = redis_client
    queued = JobResponse(
        job_id="interrupted-job",
        status=JobStatus.QUEUED,
        progress=0,
        message="Sırada.",
    )
    completed = JobResponse(
        job_id="completed-job",
        status=JobStatus.COMPLETED,
        progress=100,
        message="Tamamlandı.",
    )
    running_elsewhere = JobResponse(
        job_id="running-on-old-process",
        status=JobStatus.PROCESSING,
        progress=50,
        message="Hazırlanıyor…",
    )
    redis_client.values = {
        f"job:{queued.job_id}": queued.model_dump_json(),
        f"job:{completed.job_id}": completed.model_dump_json(),
        # The previous process is still alive during a deploy and finishes this one.
        f"job:{running_elsewhere.job_id}": running_elsewhere.model_dump_json(),
        f"job_owner:{running_elsewhere.job_id}": "old-process",
        "instance:old-process": "1",
        # The dead process had taken one guest use for the cut-off dub.
        f"job_owner:{queued.job_id}": "dead-process",
        f"job_refund:{queued.job_id}": '[["203.0.113.9", "export"]]',
    }
    refunded: list[tuple[str, str]] = []

    async def fake_refund(client_id: str, *, namespace: str) -> None:
        refunded.append((client_id, namespace))

    from backend.services import rate_limit_service
    original_refund = rate_limit_service.export_rate_limiter.refund
    rate_limit_service.export_rate_limiter.refund = fake_refund
    try:
        recovered = asyncio.run(registry.recover_interrupted_jobs())
    finally:
        rate_limit_service.export_rate_limiter.refund = original_refund

    assert recovered == 1
    assert refunded == [("203.0.113.9", "export")]
    assert f"job_refund:{queued.job_id}" not in redis_client.values
    still_running = asyncio.run(registry.get(running_elsewhere.job_id))
    assert still_running is not None and still_running.status == JobStatus.PROCESSING
    failed = asyncio.run(registry.get(queued.job_id))
    untouched = asyncio.run(registry.get(completed.job_id))
    assert failed is not None
    assert failed.status == JobStatus.FAILED
    assert failed.error == "Video yarıda kaldı. «Videoyu tekrar oluştur»a bas."
    assert untouched is not None
    assert untouched.status == JobStatus.COMPLETED


def enable_local_lip_sync(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(app_config, "LIPSYNC_ENABLED", True)
    monkeypatch.setattr(app_config, "LIPSYNC_PROVIDER", "local")
    monkeypatch.setenv("APP_ENV", "development")


@pytest.fixture(autouse=True)
def job_dependencies_are_available(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setenv("PUBLIC_DEMO_MODE", "true")
    monkeypatch.setenv("DEMO_MAX_RECORDING_SIZE_MB", "10")
    service = jobs_router.dubbing_job_service
    video_path = tmp_path / "input.mp4"
    video_path.write_bytes(b"video")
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


def test_ai_job_is_created_and_can_be_polled(
    monkeypatch: pytest.MonkeyPatch,
    auth_headers_factory,
) -> None:
    async def keep_queued(*_args, **_kwargs) -> None:
        return None

    monkeypatch.setattr(
        jobs_router.dubbing_job_service,
        "run_ai_job",
        keep_queued,
    )
    response = client.post(
        "/api/jobs/dubbing-ai",
        headers=auth_headers_factory(membership_tier="vip"),
        json={
            "video_id": str(uuid4()),
            "text": "Merhaba dünya",
            "voice_style": "dramatic",
            "mute_original_audio": True,
            "burn_subtitles": True,
        },
    )

    assert response.status_code == 202
    created = response.json()
    assert created["status"] == "queued"
    assert created["progress"] == 0

    asyncio.run(jobs_router.job_registry.update(
        created["job_id"],
        status=JobStatus.PROCESSING,
        progress=55,
        message="Video birleştiriliyor.",
    ))
    polled = client.get(f"/api/jobs/{created['job_id']}")

    assert polled.status_code == 200
    assert polled.json()["status"] == "processing"
    assert polled.json()["progress"] == 55
    assert polled.json()["message"] == "Video birleştiriliyor."


def test_template_job_records_catalog_source(
    monkeypatch: pytest.MonkeyPatch,
    auth_headers_factory,
    db_session,
) -> None:
    async def keep_queued(*_args, **_kwargs) -> None:
        return None

    monkeypatch.setattr(jobs_router.dubbing_job_service, "run_ai_job", keep_queued)
    response = client.post(
        "/api/jobs/dubbing-ai",
        headers=auth_headers_factory(membership_tier="vip"),
        json={
            "video_id": str(uuid4()),
            "text": "Merhaba dünya",
            "voice_style": "dramatic",
            "template_id": "tos-kopruda-ayrilik",
        },
    )

    assert response.status_code == 202
    project = db_session.query(jobs_router.models_db.DubbingProject).filter(
        jobs_router.models_db.DubbingProject.template_id == "tos-kopruda-ayrilik"
    ).one()
    assert project.source_type == "template"


def test_ai_job_is_locked_for_free_members(auth_headers_factory) -> None:
    response = client.post(
        "/api/jobs/dubbing-ai",
        headers=auth_headers_factory(membership_tier="free"),
        json={
            "video_id": str(uuid4()),
            "text": "Merhaba dünya",
            "voice_style": "dramatic",
        },
    )

    assert response.status_code == 403
    assert "VIP üyelere özel" in response.json()["detail"]


def test_lip_sync_is_locked_for_free_ai_job(
    monkeypatch: pytest.MonkeyPatch,
    auth_headers_factory,
) -> None:
    enable_local_lip_sync(monkeypatch)
    response = client.post(
        "/api/jobs/dubbing-ai",
        headers=auth_headers_factory(membership_tier="free"),
        json={
            "video_id": str(uuid4()),
            "text": "Merhaba dünya",
            "voice_style": "dramatic",
            "apply_lip_sync": True,
        },
    )

    assert response.status_code == 403
    assert response.json()["detail"] == "Bu özellik yalnızca VIP üyelere açık."


def test_recording_job_is_created_after_files_are_saved(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(app_config, "LIPSYNC_ENABLED", False)
    saved_recording = tmp_path / "line-1.webm"

    async def fake_save_recordings(_uploads, _ids, _job_id, _max_recording_size):
        saved_recording.write_bytes(b"voice")
        return [saved_recording]

    async def keep_queued(*_args, **_kwargs) -> None:
        return None

    monkeypatch.setattr(
        jobs_router.dubbing_job_service.storage_service,
        "save_recordings",
        fake_save_recordings,
    )
    monkeypatch.setattr(
        jobs_router.dubbing_job_service,
        "run_recording_job",
        keep_queued,
    )

    response = client.post(
        "/api/jobs/dubbing-recordings",
        data={
            "video_id": str(uuid4()),
            "timeline": '[{"id":"line-1","start":0.5,"end":2.0,"text":"Merhaba"}]',
            "recording_ids": '["line-1"]',
            "mute_original_audio": "true",
            "burn_subtitles": "true",
        },
        files={"recordings": ("line-1.webm", b"voice", "audio/webm")},
    )

    assert response.status_code == 202
    assert response.json()["status"] == "queued"
    assert saved_recording.is_file()


def test_subtitle_only_job_does_not_require_recordings(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, object] = {}

    async def capture_job(*args, **_kwargs) -> None:
        captured["recording_paths"] = args[3]
        captured["mute_original"] = args[4]
        captured["subtitles_only"] = args[-1]

    monkeypatch.setattr(
        jobs_router.dubbing_job_service,
        "run_recording_job",
        capture_job,
    )
    response = client.post(
        "/api/jobs/dubbing-subtitles",
        json={
            "video_id": str(uuid4()),
            "timeline": [
                {"id": "line-1", "start": 0.5, "end": 2.0, "text": "Merhaba"}
            ],
            "mute_original_audio": False,
        },
    )

    assert response.status_code == 202
    assert response.json()["status"] == "queued"
    assert captured == {
        "recording_paths": [],
        "mute_original": False,
        "subtitles_only": True,
    }


def test_subtitle_only_job_rejects_blank_text() -> None:
    response = client.post(
        "/api/jobs/dubbing-subtitles",
        json={
            "video_id": str(uuid4()),
            "timeline": [
                {"id": "line-1", "start": 0.5, "end": 2.0, "text": ""}
            ],
        },
    )

    assert response.status_code == 422


def test_recording_timeline_allows_blank_text_when_subtitles_are_disabled() -> None:
    lines, recording_ids = jobs_router.validate_recording_timeline(
        '[{"id":"line-1","start":0.5,"end":2.0,"text":""}]',
        '["line-1"]',
        5.0,
        False,
    )

    assert lines[0].text == ""
    assert recording_ids == ["line-1"]


def test_recording_timeline_rejects_blank_text_when_subtitles_are_enabled() -> None:
    with pytest.raises(HTTPException) as exc_info:
        jobs_router.validate_recording_timeline(
            '[{"id":"line-1","start":0.5,"end":2.0,"text":""}]',
            '["line-1"]',
            5.0,
            True,
        )

    assert exc_info.value.status_code == 422


def test_lip_sync_is_locked_for_free_recording_job(
    monkeypatch: pytest.MonkeyPatch,
    auth_headers_factory,
) -> None:
    enable_local_lip_sync(monkeypatch)
    response = client.post(
        "/api/jobs/dubbing-recordings",
        headers=auth_headers_factory(membership_tier="free"),
        data={
            "video_id": str(uuid4()),
            "timeline": '[{"id":"line-1","start":0.5,"end":2.0,"text":"Merhaba"}]',
            "recording_ids": '["line-1"]',
            "apply_lip_sync": "true",
        },
        files={"recordings": ("line-1.webm", b"voice", "audio/webm")},
    )

    assert response.status_code == 403
    assert response.json()["detail"] == "Bu özellik yalnızca VIP üyelere açık."


def test_vip_recording_job_forwards_lip_sync_flag(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    auth_headers_factory,
) -> None:
    saved_recording = tmp_path / "line-1.webm"
    captured: dict[str, object] = {}

    async def fake_save_recordings(_uploads, _ids, _job_id, _max_recording_size):
        saved_recording.write_bytes(b"voice")
        return [saved_recording]

    async def capture_job(*args, **_kwargs) -> None:
        captured["apply_lip_sync"] = args[-2]

    monkeypatch.setattr(
        jobs_router.dubbing_job_service.storage_service,
        "save_recordings",
        fake_save_recordings,
    )
    monkeypatch.setattr(
        jobs_router.dubbing_job_service,
        "run_recording_job",
        capture_job,
    )

    enable_local_lip_sync(monkeypatch)
    response = client.post(
        "/api/jobs/dubbing-recordings",
        headers=auth_headers_factory(membership_tier="vip"),
        data={
            "video_id": str(uuid4()),
            "timeline": '[{"id":"line-1","start":0.5,"end":2.0,"text":"Merhaba"}]',
            "recording_ids": '["line-1"]',
            "apply_lip_sync": "true",
        },
        files={"recordings": ("line-1.webm", b"voice", "audio/webm")},
    )

    assert response.status_code == 202
    assert captured["apply_lip_sync"] is True


def test_lip_sync_is_rejected_for_vip_when_feature_is_disabled(
    monkeypatch: pytest.MonkeyPatch,
    auth_headers_factory,
) -> None:
    monkeypatch.setattr(app_config, "LIPSYNC_ENABLED", False)
    monkeypatch.setattr(app_config, "LIPSYNC_PROVIDER", "disabled")

    response = client.post(
        "/api/jobs/dubbing-ai",
        headers=auth_headers_factory(membership_tier="vip"),
        json={
            "video_id": str(uuid4()),
            "text": "Merhaba dünya",
            "voice_style": "dramatic",
            "apply_lip_sync": True,
        },
    )

    assert response.status_code == 503
    assert response.json()["detail"] == (
        "Dudak senkronizasyonu özelliği şu anda kullanıma kapalıdır."
    )


def test_vip_lip_sync_job_fails_cleanly_when_local_models_are_missing(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    auth_headers_factory,
) -> None:
    enable_local_lip_sync(monkeypatch)
    service = jobs_router.dubbing_job_service
    audio_path = tmp_path / "voice.mp3"
    subtitle_path = tmp_path / "subtitle.ass"

    async def fake_tts(_text, _style, destination):
        destination.write_bytes(b"audio")

    monkeypatch.setattr(service.storage_service, "audio_path", lambda _id: audio_path)
    monkeypatch.setattr(service.storage_service, "subtitle_path", lambda _id: subtitle_path)
    monkeypatch.setattr(service.tts_service, "generate_voiceover", fake_tts)
    monkeypatch.setattr(
        service,
        "lip_sync_service",
        LipSyncService(
            weights_dir=tmp_path / "missing-weights",
            inference_script=tmp_path / "missing-inference.py",
        ),
    )

    response = client.post(
        "/api/jobs/dubbing-ai",
        headers=auth_headers_factory(membership_tier="vip"),
        json={
            "video_id": str(uuid4()),
            "text": "Merhaba dünya",
            "voice_style": "dramatic",
            "apply_lip_sync": True,
        },
    )

    assert response.status_code == 202
    polled = client.get(f"/api/jobs/{response.json()['job_id']}")
    assert polled.status_code == 200
    assert polled.json()["status"] == "failed"
    assert polled.json()["error"] == (
        "Dudak senkronizasyonu model dosyaları sunucuda bulunamadı. "
        "Dudak senkronizasyonunu kapatıp tekrar dene."
    )


def test_recording_job_rejects_timeline_after_video_end() -> None:
    response = client.post(
        "/api/jobs/dubbing-recordings",
        data={
            "video_id": str(uuid4()),
            "timeline": '[{"id":"line-1","start":5.0,"end":6.02,"text":"Taşan replik"}]',
            "recording_ids": '["line-1"]',
            "mute_original_audio": "true",
            "burn_subtitles": "true",
        },
        files={"recordings": ("line-1.webm", b"voice", "audio/webm")},
    )

    assert response.status_code == 422
    assert response.json()["detail"] == (
        "Son replik videodan sonra bitiyor. "
        "Son repliği video bitmeden bitir."
    )


def test_completed_job_returns_download_url() -> None:
    job = asyncio.run(jobs_router.job_registry.create())
    completed = asyncio.run(jobs_router.job_registry.complete(job.job_id, str(uuid4())))

    response = client.get(f"/api/jobs/{job.job_id}")

    assert response.status_code == 200
    assert response.json()["status"] == "completed"
    assert response.json()["progress"] == 100
    assert response.json()["output_video_id"] == completed.output_video_id
    assert response.json()["download_url"].startswith("/api/video/download/")


def test_failed_job_returns_error() -> None:
    job = asyncio.run(jobs_router.job_registry.create())
    asyncio.run(jobs_router.job_registry.fail(job.job_id, "FFmpeg işlemi başarısız."))

    response = client.get(f"/api/jobs/{job.job_id}")

    assert response.status_code == 200
    assert response.json()["status"] == "failed"
    assert response.json()["error"] == "FFmpeg işlemi başarısız."


def test_unknown_job_returns_turkish_404() -> None:
    response = client.get(f"/api/jobs/{uuid4()}")

    assert response.status_code == 404
    assert response.json()["detail"] == "Bu dublaj işi bulunamadı. Sayfayı yenileyip tekrar dene."


def test_ai_worker_completes_job(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    service = jobs_router.dubbing_job_service
    job = asyncio.run(jobs_router.job_registry.create())
    audio_path = tmp_path / "voice.mp3"
    subtitle_path = tmp_path / "subtitle.ass"
    output_path = tmp_path / "output.mp4"
    output_id = str(uuid4())

    async def fake_tts(_text, _style, destination):
        destination.write_bytes(b"audio")

    def fake_subtitle(**kwargs):
        kwargs["output_path"].write_text("subtitle", encoding="utf-8")

    def fake_process(*_args, **kwargs):
        output_path.write_bytes(b"mp4")
        return output_path

    monkeypatch.setattr(service.storage_service, "audio_path", lambda _id: audio_path)
    monkeypatch.setattr(service.storage_service, "subtitle_path", lambda _id: subtitle_path)
    monkeypatch.setattr(
        service.storage_service,
        "new_output_path",
        lambda: (output_id, output_path),
    )
    monkeypatch.setattr(service.storage_service, "register_output", lambda *_: None)
    monkeypatch.setattr(service.tts_service, "generate_voiceover", fake_tts)
    monkeypatch.setattr(service.subtitle_service, "create_ass", fake_subtitle)
    monkeypatch.setattr(service.ffmpeg_service, "process_video", fake_process)

    asyncio.run(
        service.run_ai_job(
            job.job_id,
            ProcessRequest(
                video_id=str(uuid4()),
                text="Merhaba",
                voice_style="dramatic",
            ),
        )
    )

    completed = asyncio.run(jobs_router.job_registry.get(job.job_id))
    assert completed is not None
    assert completed.status == JobStatus.COMPLETED
    assert completed.progress == 100
    assert completed.output_video_id == output_id
    assert not audio_path.exists()
    assert not subtitle_path.exists()


def test_ai_worker_applies_lip_sync_before_ffmpeg(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    service = jobs_router.dubbing_job_service
    job = asyncio.run(jobs_router.job_registry.create())
    audio_path = tmp_path / "voice.mp3"
    subtitle_path = tmp_path / "subtitle.ass"
    lip_sync_path = tmp_path / "lip-sync.mp4"
    output_path = tmp_path / "output.mp4"
    output_id = str(uuid4())
    pipeline_order: list[str] = []
    progress_messages: list[str] = []
    original_update = service.registry.update

    async def fake_tts(_text, _style, destination):
        destination.write_bytes(b"audio")

    async def fake_lip_sync(_video, _audio, destination):
        pipeline_order.append("lip-sync")
        destination.write_bytes(b"lip-sync-video")
        return destination

    def fake_subtitle(**kwargs):
        kwargs["output_path"].write_text("subtitle", encoding="utf-8")

    def fake_process(*_args, **_kwargs):
        pipeline_order.append("ffmpeg")
        output_path.write_bytes(b"mp4")
        return output_path

    def capture_progress(*args, **kwargs):
        if kwargs.get("message"):
            progress_messages.append(kwargs["message"])
        return original_update(*args, **kwargs)

    monkeypatch.setattr(service.storage_service, "audio_path", lambda _id: audio_path)
    monkeypatch.setattr(service.storage_service, "subtitle_path", lambda _id: subtitle_path)
    monkeypatch.setattr(service.storage_service, "lip_sync_video_path", lambda _id: lip_sync_path)
    monkeypatch.setattr(service.storage_service, "new_output_path", lambda: (output_id, output_path))
    monkeypatch.setattr(service.storage_service, "register_output", lambda *_: None)
    monkeypatch.setattr(service.registry, "update", capture_progress)
    monkeypatch.setattr(service.tts_service, "generate_voiceover", fake_tts)
    monkeypatch.setattr(service.lip_sync_service, "apply_lip_sync", fake_lip_sync)
    monkeypatch.setattr(service.subtitle_service, "create_ass", fake_subtitle)
    monkeypatch.setattr(service.ffmpeg_service, "process_video", fake_process)

    asyncio.run(
        service.run_ai_job(
            job.job_id,
            ProcessRequest(
                video_id=str(uuid4()),
                text="Merhaba",
                voice_style="dramatic",
                apply_lip_sync=True,
            ),
            membership_tier="vip",
        )
    )

    completed = asyncio.run(jobs_router.job_registry.get(job.job_id))
    assert completed is not None
    assert completed.status == JobStatus.COMPLETED
    assert pipeline_order == ["lip-sync", "ffmpeg"]
    assert "Yüz analiz ediliyor…" in progress_messages
    assert "Dudak senkronizasyonu uygulanıyor…" in progress_messages


def test_ai_worker_marks_job_failed(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    service = jobs_router.dubbing_job_service
    job = asyncio.run(jobs_router.job_registry.create())
    audio_path = tmp_path / "voice.mp3"
    subtitle_path = tmp_path / "subtitle.ass"

    async def failing_tts(*_args):
        raise RuntimeError("TTS servisi kullanılamıyor.")

    monkeypatch.setattr(service.storage_service, "audio_path", lambda _id: audio_path)
    monkeypatch.setattr(service.storage_service, "subtitle_path", lambda _id: subtitle_path)
    monkeypatch.setattr(service.tts_service, "generate_voiceover", failing_tts)

    asyncio.run(
        service.run_ai_job(
            job.job_id,
            ProcessRequest(
                video_id=str(uuid4()),
                text="Merhaba",
                voice_style="dramatic",
            ),
        )
    )

    failed = asyncio.run(jobs_router.job_registry.get(job.job_id))
    assert failed is not None
    assert failed.status == JobStatus.FAILED
    # Tool and service errors stay in the logs; the user gets a plain next step.
    assert failed.error == "Video hazırlanamadı. Birkaç dakika sonra tekrar dene."


def test_ai_worker_voices_each_timeline_line_at_its_start(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    service = jobs_router.dubbing_job_service
    job = asyncio.run(jobs_router.job_registry.create())
    output_path = tmp_path / "output.mp4"
    output_id = str(uuid4())
    voiced: list[tuple[str | None, str, int]] = []
    fitted: list[tuple[str, float]] = []
    mixed: dict = {}
    subtitles: dict = {}

    async def fake_line(line, _style, destination, speaker_slot=0):
        voiced.append((line.speaker, line.expressive_text, speaker_slot))
        destination.write_bytes(b"mp3")
        if speaker_slot:
            note_elevenlabs_failure()
            return "edge"
        return "elevenlabs"

    monkeypatch.setenv("ELEVENLABS_API_KEY", "test-key")

    def fake_fit(source, max_seconds, destination):
        fitted.append((source.name, round(max_seconds, 2)))
        destination.write_bytes(b"wav")
        return 2.5

    def fake_timeline_ass(**kwargs):
        subtitles.update(kwargs)
        kwargs["output_path"].write_text("subtitle", encoding="utf-8")

    def fake_recordings(_video, audio_paths, spans, *_args, **_kwargs):
        mixed["paths"] = [path.name for path in audio_paths]
        mixed["spans"] = spans
        output_path.write_bytes(b"mp4")
        return output_path

    monkeypatch.setattr(service.storage_service, "audio_path", lambda job_id: tmp_path / f"{job_id}.mp3")
    monkeypatch.setattr(service.storage_service, "subtitle_path", lambda _id: tmp_path / "subtitle.ass")
    monkeypatch.setattr(service.storage_service, "get_video_path", lambda _id: tmp_path / "source.mp4")
    monkeypatch.setattr(
        service.storage_service,
        "get_video_metadata",
        lambda _id: {"duration_seconds": 10.0, "has_audio": True, "original_filename": "bunny.mp4"},
    )
    monkeypatch.setattr(service.storage_service, "new_output_path", lambda: (output_id, output_path))
    monkeypatch.setattr(service.storage_service, "register_output", lambda *_: None)
    monkeypatch.setattr(service.tts_service, "synthesize_line", fake_line)
    monkeypatch.setattr(service.ffmpeg_service, "fit_audio", fake_fit)
    monkeypatch.setattr(service.subtitle_service, "create_timeline_ass", fake_timeline_ass)
    monkeypatch.setattr(service.ffmpeg_service, "process_recordings", fake_recordings)

    asyncio.run(
        service.run_ai_job(
            job.job_id,
            ProcessRequest(
                video_id=str(uuid4()),
                text="Sincap: Bugün bu kelebek benim!\nTavşan: Ne yapıyorsunuz siz?!",
                voice_style="energetic",
                timeline=[
                    {"id": "l2", "start": 5, "end": 7, "text": "Tavşan: Ne yapıyorsunuz siz?!"},
                    {"id": "l1", "start": 1, "end": 3, "text": "Sincap: Bugün bu kelebek benim!"},
                ],
            ),
            membership_tier="vip",
        )
    )

    completed = asyncio.run(jobs_router.job_registry.get(job.job_id))
    assert completed is not None
    assert completed.status == JobStatus.COMPLETED
    assert voiced == [
        ("Sincap", "[excited] Bugün bu kelebek benim!", 0),
        ("Tavşan", "[shouting] Ne yapıyorsunuz siz?!", 1),
    ]
    assert completed.backup_voice is True
    # Each line may use the silence before the next line (or the video end).
    assert [room for _name, room in fitted] == [4.0, 5.0]
    assert mixed["spans"] == [(1.0, 3.5), (5.0, 7.5)]
    assert [line.text for line in subtitles["lines"]] == ["Bugün bu kelebek benim!", "Ne yapıyorsunuz siz?!"]
    assert not any(tmp_path.glob(f"{job.job_id}-line*"))


def test_ai_request_rejects_overlapping_timeline() -> None:
    with pytest.raises(ValueError):
        ProcessRequest(
            video_id="v",
            text="a",
            voice_style="robot",
            timeline=[
                {"id": "a", "start": 0, "end": 3, "text": "Bir"},
                {"id": "b", "start": 2, "end": 4, "text": "İki"},
            ],
        )


def test_recording_timeline_accepts_the_rounded_end_of_the_video() -> None:
    # The client only knows 16.77; the real duration is 16.7655 s.
    timeline = '[{"id": "a", "start": 14.37, "end": 16.77, "text": "Olamaz"}]'
    lines, _ids = jobs_router.validate_recording_timeline(timeline, '["a"]', 16.7655, True)
    assert lines[0].end == 16.7655

    with pytest.raises(HTTPException):
        jobs_router.validate_recording_timeline(timeline.replace("16.77", "16.9"), '["a"]', 16.7655, True)


def test_backup_voice_notice_only_after_a_real_elevenlabs_failure(tmp_path, monkeypatch) -> None:
    """A spent monthly budget also gives Edge voices, but "try again later" would not help then."""

    service = jobs_router.dubbing_job_service
    job = asyncio.run(jobs_router.job_registry.create("AI dublaj export sırasına alındı."))
    monkeypatch.setenv("ELEVENLABS_API_KEY", "test-key")

    async def fake_line(_line, _style, destination, speaker_slot=0):
        destination.write_bytes(b"mp3")
        return "edge"

    def fake_fit(_source, _max_seconds, destination):
        destination.write_bytes(b"wav")
        return 1.0

    output_path = tmp_path / "out.mp4"

    def fake_recordings(*_args, **_kwargs):
        output_path.write_bytes(b"mp4")
        return output_path

    monkeypatch.setattr(service.storage_service, "audio_path", lambda job_id: tmp_path / f"{job_id}.mp3")
    monkeypatch.setattr(service.storage_service, "subtitle_path", lambda _id: tmp_path / "subtitle.ass")
    monkeypatch.setattr(service.storage_service, "get_video_path", lambda _id: tmp_path / "source.mp4")
    monkeypatch.setattr(
        service.storage_service,
        "get_video_metadata",
        lambda _id: {"duration_seconds": 10.0, "has_audio": True, "original_filename": "a.mp4"},
    )
    monkeypatch.setattr(service.storage_service, "new_output_path", lambda: (str(uuid4()), output_path))
    monkeypatch.setattr(service.storage_service, "register_output", lambda *_: None)
    monkeypatch.setattr(service.tts_service, "synthesize_line", fake_line)
    monkeypatch.setattr(service.ffmpeg_service, "fit_audio", fake_fit)
    monkeypatch.setattr(
        service.subtitle_service,
        "create_timeline_ass",
        lambda **kwargs: kwargs["output_path"].write_text("s", encoding="utf-8"),
    )
    monkeypatch.setattr(service.ffmpeg_service, "process_recordings", fake_recordings)

    asyncio.run(
        service.run_ai_job(
            job.job_id,
            ProcessRequest(
                video_id=str(uuid4()),
                text="Merhaba",
                voice_style="energetic",
                timeline=[{"id": "l1", "start": 1, "end": 3, "text": "Merhaba"}],
            ),
        )
    )

    completed = asyncio.run(jobs_router.job_registry.get(job.job_id))
    assert completed is not None
    assert completed.status == JobStatus.COMPLETED
    assert completed.backup_voice is False


def test_sweeper_never_fails_a_job_of_its_own_process() -> None:
    class MemoryRedis:
        def __init__(self) -> None:
            self.values: dict[str, str] = {}

        async def setex(self, key: str, _ttl: int, value: str) -> None:
            self.values[key] = value

        async def get(self, key: str) -> str | None:
            return self.values.get(key)

        async def exists(self, key: str) -> int:
            return int(key in self.values)

        async def delete(self, key: str) -> None:
            self.values.pop(key, None)

        async def scan_iter(self, match: str):
            for key in list(self.values):
                if key.startswith("job:"):
                    yield key

    registry = JobRegistry()
    redis_client = MemoryRedis()
    registry._redis = redis_client
    job = asyncio.run(registry.create("Sırada."))
    # Redis restarted and lost every key; the next progress update writes the job back.
    redis_client.values.clear()
    asyncio.run(registry.update(job.job_id, progress=40))

    assert asyncio.run(registry.recover_interrupted_jobs()) == 0
    assert asyncio.run(registry.get(job.job_id)).status == JobStatus.QUEUED
    # The heartbeat writes the owner key again for other processes.
    asyncio.run(registry.heartbeat())
    assert redis_client.values[f"job_owner:{job.job_id}"]


def test_job_errors_keep_their_useful_reason() -> None:
    from backend.services.job_service import user_facing_job_error
    from backend.services.lip_sync_service import LipSyncError

    assert user_facing_job_error(HTTPException(status_code=404, detail="Video bulunamadı.")) == "Video bulunamadı."
    assert user_facing_job_error(LipSyncError("Dudak senkronizasyonu kapalı.")) == "Dudak senkronizasyonu kapalı."
    assert user_facing_job_error(RuntimeError("edge-tts 503")) == "Video hazırlanamadı. Birkaç dakika sonra tekrar dene."
