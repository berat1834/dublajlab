from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path
from threading import RLock
from uuid import uuid4

from fastapi import HTTPException, status

from backend.config import max_concurrent_exports, max_pending_exports
from backend.models import DubbingLine, JobResponse, JobStatus, ProcessRequest
from backend.services.ffmpeg_service import FFmpegService, MediaProcessingError
from backend.services.file_storage import FileStorageService
from backend.services.lip_sync_service import LipSyncService
from backend.services.subtitle_service import SubtitleService
from backend.services.tts_service import TTSService, elevenlabs_failure_count
from backend.services.voice_budget import limited_voice_budget
from backend.services.voice_script import assign_speaker_slots, parse_line, parse_script


logger = logging.getLogger(__name__)


from backend.config import get_redis_url
import redis.asyncio as redis
import json

EXPORT_WAITING_MESSAGE = "Sunucu yoğun, dublajın sırada bekliyor…"
EXPORT_CAPACITY_ERROR = (
    "Sunucu şu anda çok yoğun. Birkaç dakika sonra tekrar dene."
)
JOB_FAILED_MESSAGE = "Video oluşturulamadı."
JOB_GENERIC_ERROR = "Video hazırlanamadı. Birkaç dakika sonra tekrar dene."
JOB_INTERRUPTED_MESSAGE = "Sunucu yeniden başladığı için video yarıda kaldı."
JOB_INTERRUPTED_ERROR = "Video yarıda kaldı. «Videoyu tekrar oluştur»a bas."


def user_facing_job_error(exc: BaseException) -> str:
    """What the user sees when a dub fails: our own Turkish texts, never tool output."""

    from backend.services.storage_provider import STORAGE_UPLOAD_ERROR

    from backend.services.lip_sync_service import LipSyncError

    if isinstance(exc, HTTPException) and isinstance(exc.detail, str):
        # e.g. "Video bulunamadı." when the uploaded video was already cleaned up.
        return exc.detail
    message = str(exc).strip()
    if isinstance(exc, (MediaProcessingError, LipSyncError)) and message:
        return message
    if message == STORAGE_UPLOAD_ERROR:
        return message
    return JOB_GENERIC_ERROR


class ExportSlots:
    """Caps concurrent FFmpeg exports in this process; extra jobs wait in FIFO order.

    Exports run as BackgroundTasks inside the single API worker, so without a cap
    a burst of exports would saturate the CPU and slow down every API request.
    """

    def __init__(self) -> None:
        self._semaphore: asyncio.Semaphore | None = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._running = 0
        self._waiting = 0

    def _current_semaphore(self) -> asyncio.Semaphore:
        # asyncio primitives bind to one event loop; tests may run several loops.
        loop = asyncio.get_running_loop()
        if self._semaphore is None or self._loop is not loop:
            self._semaphore = asyncio.Semaphore(max_concurrent_exports())
            self._loop = loop
        return self._semaphore

    @property
    def running(self) -> int:
        return self._running

    @property
    def waiting(self) -> int:
        return self._waiting

    def has_capacity(self) -> bool:
        return self._running + self._waiting < max_pending_exports()

    @asynccontextmanager
    async def slot(
        self,
        on_wait: Callable[[], Awaitable[None]] | None = None,
    ) -> AsyncIterator[None]:
        semaphore = self._current_semaphore()
        self._waiting += 1
        try:
            if semaphore.locked() and on_wait is not None:
                await on_wait()
            await semaphore.acquire()
        finally:
            self._waiting -= 1
        self._running += 1
        try:
            yield
        finally:
            self._running -= 1
            semaphore.release()


# Each running server process; during a Railway deploy the old and the new one overlap.
INSTANCE_ID = uuid4().hex
INSTANCE_ALIVE_SECONDS = 90
JOB_KEEP_SECONDS = 86400


class JobRegistry:
    """Jobs of this process in memory, every job in Redis so any process can answer."""

    def __init__(self) -> None:
        self._jobs: dict[str, JobResponse] = {}
        # Jobs this process runs: their memory copy is the newest one.
        self._local_jobs: set[str] = set()
        self._lock = RLock()
        redis_url = get_redis_url()
        self._redis = redis.from_url(redis_url, decode_responses=True) if redis_url else None

    async def heartbeat(self) -> None:
        """Tells other processes that this one is alive and still runs its jobs."""
        if self._redis:
            try:
                await self._redis.setex(f"instance:{INSTANCE_ID}", INSTANCE_ALIVE_SECONDS, "1")
                # Redis may have restarted and lost them: other processes must still
                # see that our unfinished jobs are running here.
                with self._lock:
                    running = [
                        job_id for job_id in self._local_jobs
                        if self._jobs[job_id].status in {JobStatus.QUEUED, JobStatus.PROCESSING}
                    ]
                    finished = [job_id for job_id in self._local_jobs if job_id not in running]
                    # Finished jobs stay readable in Redis; memory keeps only running ones.
                    for job_id in finished:
                        self._local_jobs.discard(job_id)
                        self._jobs.pop(job_id, None)
                for job_id in running:
                    await self._redis.setex(f"job_owner:{job_id}", JOB_KEEP_SECONDS, INSTANCE_ID)
            except Exception as e:
                logger.error(f"Redis heartbeat error: {e}")

    async def remember_refunds(self, job_id: str, uses: list[tuple[str, str]]) -> None:
        """Daily uses to give back if the process dies before the job ends."""
        if self._redis and uses:
            try:
                await self._redis.setex(f"job_refund:{job_id}", JOB_KEEP_SECONDS, json.dumps(uses))
            except Exception as e:
                logger.error(f"Redis refund save error for job {job_id}: {e}")

    async def forget_refunds(self, job_id: str) -> None:
        if self._redis:
            try:
                await self._redis.delete(f"job_refund:{job_id}")
            except Exception as e:
                logger.error(f"Redis refund delete error for job {job_id}: {e}")

    async def _save_to_redis(self, job: JobResponse) -> None:
        if self._redis:
            try:
                await self._redis.setex(f"job:{job.job_id}", JOB_KEEP_SECONDS, job.model_dump_json())
            except Exception as e:
                logger.error(f"Redis save error for job {job.job_id}: {e}")

    async def create(self, message: str = "Export sırasına alındı.") -> JobResponse:
        job = JobResponse(
            job_id=str(uuid4()),
            status=JobStatus.QUEUED,
            progress=0,
            message=message,
        )
        with self._lock:
            self._jobs[job.job_id] = job
            self._local_jobs.add(job.job_id)
        if self._redis:
            try:
                await self._redis.setex(f"job_owner:{job.job_id}", JOB_KEEP_SECONDS, INSTANCE_ID)
            except Exception as e:
                logger.error(f"Redis owner save error for job {job.job_id}: {e}")
        await self._save_to_redis(job)
        return job.model_copy(deep=True)

    async def get(self, job_id: str) -> JobResponse | None:
        with self._lock:
            job = self._jobs.get(job_id)
            if job and (job_id in self._local_jobs or not self._redis):
                return job.model_copy(deep=True)

        # Another process runs it (e.g. the previous one during a deploy): its
        # progress is only in Redis, so a stale memory copy must not be served.
        if self._redis:
            try:
                data = await self._redis.get(f"job:{job_id}")
                if data:
                    return JobResponse.model_validate_json(data)
            except Exception as e:
                logger.error(f"Redis read error for job {job_id}: {e}")

        return job.model_copy(deep=True) if job else None

    async def update(
        self,
        job_id: str,
        *,
        status: JobStatus | None = None,
        progress: int | None = None,
        message: str | None = None,
        backup_voice: bool | None = None,
    ) -> JobResponse:
        with self._lock:
            current = self._jobs[job_id]
            updated = current.model_copy(
                update={
                    "status": status if status is not None else current.status,
                    "progress": progress if progress is not None else current.progress,
                    "message": message if message is not None else current.message,
                    "backup_voice": backup_voice if backup_voice is not None else current.backup_voice,
                }
            )
            self._jobs[job_id] = updated
            
        await self._save_to_redis(updated)
        return updated.model_copy(deep=True)

    async def complete(
        self,
        job_id: str,
        output_video_id: str,
        download_url: str | None = None,
    ) -> JobResponse:
        with self._lock:
            current = self._jobs[job_id]
            updated = current.model_copy(
                update={
                    "status": JobStatus.COMPLETED,
                    "progress": 100,
                    "message": "Dublaj videosu hazır.",
                    "output_video_id": output_video_id,
                    "download_url": download_url or f"/api/video/download/{output_video_id}",
                    "error": None,
                }
            )
            self._jobs[job_id] = updated
            
        await self._save_to_redis(updated)
        return updated.model_copy(deep=True)

    async def fail(self, job_id: str, error: str) -> JobResponse:
        with self._lock:
            current = self._jobs[job_id]
            updated = current.model_copy(
                update={
                    "status": JobStatus.FAILED,
                    "message": JOB_FAILED_MESSAGE,
                    "error": error,
                }
            )
            self._jobs[job_id] = updated
            
        await self._save_to_redis(updated)
        return updated.model_copy(deep=True)

    async def _owner_is_alive(self, job_id: str) -> bool:
        owner = await self._redis.get(f"job_owner:{job_id}")
        if not owner:
            return False
        if owner == INSTANCE_ID:
            return True
        return bool(await self._redis.exists(f"instance:{owner}"))

    async def _refund_orphan(self, job_id: str) -> None:
        from backend.services.rate_limit_service import export_rate_limiter

        data = await self._redis.get(f"job_refund:{job_id}")
        if not data:
            return
        for client_id, namespace in json.loads(data):
            await export_rate_limiter.refund(client_id, namespace=namespace)
        await self._redis.delete(f"job_refund:{job_id}")

    async def recover_interrupted_jobs(self) -> int:
        """Fails unfinished jobs whose process is gone, and gives back their daily uses.

        Jobs of a process that is still alive (the old one during a deploy) are left
        alone: they finish there and write their result to Redis.
        """
        if not self._redis:
            return 0

        recovered = 0
        try:
            async for key in self._redis.scan_iter(match="job:*"):
                data = await self._redis.get(key)
                if not data:
                    continue
                job = JobResponse.model_validate_json(data)
                if job.status not in {JobStatus.QUEUED, JobStatus.PROCESSING}:
                    continue
                # Our own jobs are alive by definition, even if Redis lost their owner key.
                if job.job_id in self._local_jobs or await self._owner_is_alive(job.job_id):
                    continue
                failed = job.model_copy(update={
                    "status": JobStatus.FAILED,
                    "message": JOB_INTERRUPTED_MESSAGE,
                    "error": JOB_INTERRUPTED_ERROR,
                })
                with self._lock:
                    self._jobs[job.job_id] = failed
                await self._save_to_redis(failed)
                await self._refund_orphan(job.job_id)
                recovered += 1
        except Exception:
            logger.exception("Could not recover interrupted jobs from Redis.")
            raise

        return recovered


class DubbingJobService:
    def __init__(
        self,
        registry: JobRegistry,
        storage_service: FileStorageService | None = None,
        ffmpeg_service: FFmpegService | None = None,
        tts_service: TTSService | None = None,
        subtitle_service: SubtitleService | None = None,
        lip_sync_service: LipSyncService | None = None,
    ) -> None:
        self.registry = registry
        self.storage_service = storage_service or FileStorageService()
        self.ffmpeg_service = ffmpeg_service or FFmpegService()
        self.tts_service = tts_service or TTSService()
        self.subtitle_service = subtitle_service or SubtitleService()
        self.lip_sync_service = lip_sync_service or LipSyncService()
        self.export_slots = ExportSlots()
        # Jobs that already got (paid) ElevenLabs voices.
        self._paid_voice_jobs: set[str] = set()

    def used_paid_voice(self, job_id: str) -> bool:
        """True once per job when ElevenLabs voiced at least one line of it."""
        if job_id in self._paid_voice_jobs:
            self._paid_voice_jobs.discard(job_id)
            return True
        return False

    def has_export_capacity(self) -> bool:
        return self.export_slots.has_capacity()

    async def _mark_waiting(self, job_id: str) -> None:
        try:
            await self.registry.update(job_id, message=EXPORT_WAITING_MESSAGE)
        except Exception:
            logger.exception("Could not mark export job %s as waiting.", job_id)

    async def run_ai_job(self, job_id: str, payload: ProcessRequest, membership_tier: str = "free") -> None:
        async with self.export_slots.slot(lambda: self._mark_waiting(job_id)):
            with limited_voice_budget(membership_tier != "vip"):
                await self._run_ai_job(job_id, payload, membership_tier)

    async def _voice_timeline(
        self,
        job_id: str,
        payload: ProcessRequest,
        duration: float,
        temp_paths: list[Path],
    ) -> tuple[list[Path], list[tuple[float, float]], list[DubbingLine]]:
        """Voice every timeline line separately and place it at its own start time.

        A line may run past its end into the silence before the next line; if it
        is still too long it is sped up (FFmpegService.fit_audio).
        Returns the fitted audio files, their (start, end) slots and the subtitle lines.
        """

        voiced = sorted((line for line in payload.timeline or [] if line.text), key=lambda line: line.start)
        script = [parse_line(line.text) for line in voiced]
        slots = assign_speaker_slots(script)
        audio_paths: list[Path] = []
        spans: list[tuple[float, float]] = []
        subtitle_lines: list[DubbingLine] = []
        for index, (line, script_line, slot) in enumerate(zip(voiced, script, slots)):
            raw_path = self.storage_service.audio_path(f"{job_id}-line{index}")
            fitted_path = raw_path.with_suffix(".wav")
            temp_paths.extend([raw_path, fitted_path])
            failures_before = elevenlabs_failure_count()
            await self.tts_service.synthesize_line(
                script_line, payload.voice_style, raw_path, speaker_slot=slot
            )
            if self.tts_service.provider_of(raw_path) == "elevenlabs":
                self._paid_voice_jobs.add(job_id)
            # Only a real ElevenLabs failure is worth a "try again later" notice.
            if elevenlabs_failure_count() > failures_before:
                await self.registry.update(job_id, backup_voice=True)
            next_start = voiced[index + 1].start if index + 1 < len(voiced) else duration
            start = min(line.start, duration)
            room = max(line.end, min(next_start, duration)) - start
            voiced_seconds = await asyncio.to_thread(self.ffmpeg_service.fit_audio, raw_path, room, fitted_path)
            end = min(start + max(voiced_seconds, line.end - line.start), start + room)
            if end <= start:
                continue
            audio_paths.append(fitted_path)
            spans.append((start, end))
            subtitle_lines.append(
                DubbingLine(id=line.id, start=start, end=end, text=script_line.spoken_text or line.text)
            )
        if not audio_paths:
            raise MediaProcessingError("Seslendirilecek replik bulunamadı. Repliklere metin yazıp tekrar dene.")
        return audio_paths, spans, subtitle_lines

    async def _run_ai_job(self, job_id: str, payload: ProcessRequest, membership_tier: str = "free") -> None:
        output_path: Path | None = None
        audio_path = self.storage_service.audio_path(job_id)
        subtitle_path = self.storage_service.subtitle_path(job_id)
        lip_sync_video_path = self.storage_service.lip_sync_video_path(job_id)
        lip_sync_audio_path = self.storage_service.lip_sync_audio_path(job_id)
        temp_paths: list[Path] = []
        max_video_width, max_video_height = (1920, 1080) if membership_tier == "vip" else (1280, 720)
        try:
            await self.registry.update(
                job_id,
                status=JobStatus.PROCESSING,
                progress=10,
                message="AI ses hazırlanıyor…",
            )
            video_path = self.storage_service.get_video_path(payload.video_id)
            metadata = self.storage_service.get_video_metadata(payload.video_id)
            duration = float(metadata["duration_seconds"])
            timeline_audio: list[Path] = []
            timeline_spans: list[tuple[float, float]] = []
            timeline_subtitles: list[DubbingLine] = []
            if payload.timeline:
                timeline_audio, timeline_spans, timeline_subtitles = await self._voice_timeline(
                    job_id, payload, duration, temp_paths
                )
            else:
                await self.tts_service.generate_voiceover(
                    payload.text,
                    payload.voice_style,
                    audio_path,
                )
                if self.tts_service.provider_of(audio_path) == "elevenlabs":
                    self._paid_voice_jobs.add(job_id)
            processing_video_path = video_path
            if payload.apply_lip_sync and timeline_audio:
                await asyncio.to_thread(
                    self.ffmpeg_service.prepare_recording_audio,
                    timeline_audio,
                    timeline_spans,
                    lip_sync_audio_path,
                    duration,
                )
            if payload.apply_lip_sync:
                await self.registry.update(job_id, progress=35, message="Yüz analiz ediliyor…")
                await self.registry.update(
                    job_id,
                    progress=48,
                    message="Dudak senkronizasyonu uygulanıyor…",
                )
                processing_video_path = await self.lip_sync_service.apply_lip_sync(
                    video_path,
                    lip_sync_audio_path if timeline_audio else audio_path,
                    lip_sync_video_path,
                )
            await self.registry.update(job_id, progress=60, message="Altyazı hazırlanıyor…")
            if timeline_audio:
                self.subtitle_service.create_timeline_ass(
                    lines=timeline_subtitles,
                    duration_seconds=duration,
                    output_path=subtitle_path,
                    burn_subtitles=payload.burn_subtitles,
                )
            else:
                spoken = " ".join(line.spoken_text for line in parse_script(payload.text) if line.spoken_text)
                self.subtitle_service.create_ass(
                    text=spoken or payload.text,
                    duration_seconds=duration,
                    output_path=subtitle_path,
                    burn_subtitles=payload.burn_subtitles,
                )
            output_id, output_path = self.storage_service.new_output_path()
            await self.registry.update(
                job_id,
                progress=72,
                message="Video, ses ve altyazı birleştiriliyor…",
            )
            if timeline_audio:
                await asyncio.to_thread(
                    self.ffmpeg_service.process_recordings,
                    processing_video_path,
                    timeline_audio,
                    timeline_spans,
                    subtitle_path,
                    output_path,
                    duration,
                    payload.mute_original_audio if not payload.apply_lip_sync else True,
                    bool(metadata.get("has_audio", False)) if not payload.apply_lip_sync else False,
                    max_video_width,
                    max_video_height,
                    add_watermark=(membership_tier != "vip"),
                )
            else:
                await asyncio.to_thread(
                    self.ffmpeg_service.process_video,
                    processing_video_path,
                    audio_path,
                    subtitle_path,
                    output_path,
                    duration,
                    payload.mute_original_audio if not payload.apply_lip_sync else True,
                    bool(metadata.get("has_audio", False)) if not payload.apply_lip_sync else False,
                    max_video_width=max_video_width,
                    max_video_height=max_video_height,
                    add_watermark=(membership_tier != "vip")
                )
            await self.registry.update(job_id, progress=90, message="Video kaydediliyor…")
            from backend.services.storage_provider import STORAGE_UPLOAD_ERROR, get_storage_provider
            object_storage = get_storage_provider()
            if not object_storage.upload_file(output_path, output_path.name):
                raise RuntimeError(STORAGE_UPLOAD_ERROR)
            self.storage_service.register_output(
                output_id,
                {
                    "stored_filename": output_path.name,
                    "source_video_id": payload.video_id,
                    "original_filename": metadata["original_filename"],
                    "job_id": job_id,
                    "mode": "ai_voice",
                    "lip_sync_applied": payload.apply_lip_sync,
                },
            )
            await self.registry.complete(
                job_id,
                output_id,
                object_storage.get_public_url(output_path.name),
            )
        except Exception as exc:
            logger.exception("AI dubbing job %s failed: %s", job_id, exc)
            if output_path:
                output_path.unlink(missing_ok=True)
            await self.registry.fail(job_id, user_facing_job_error(exc))
        finally:
            audio_path.unlink(missing_ok=True)
            subtitle_path.unlink(missing_ok=True)
            lip_sync_video_path.unlink(missing_ok=True)
            lip_sync_audio_path.unlink(missing_ok=True)
            for temp_path in temp_paths:
                temp_path.unlink(missing_ok=True)

    async def run_recording_job(
        self,
        job_id: str,
        video_id: str,
        lines: list[DubbingLine],
        recording_paths: list[Path],
        mute_original_audio: bool,
        burn_subtitles: bool,
        max_video_width: int = 1280,
        max_video_height: int = 720,
        membership_tier: str = "free",
        apply_lip_sync: bool = False,
        subtitles_only: bool = False,
    ) -> None:
        async with self.export_slots.slot(lambda: self._mark_waiting(job_id)):
            await self._run_recording_job(
                job_id,
                video_id,
                lines,
                recording_paths,
                mute_original_audio,
                burn_subtitles,
                max_video_width,
                max_video_height,
                membership_tier,
                apply_lip_sync,
                subtitles_only,
            )

    async def _run_recording_job(
        self,
        job_id: str,
        video_id: str,
        lines: list[DubbingLine],
        recording_paths: list[Path],
        mute_original_audio: bool,
        burn_subtitles: bool,
        max_video_width: int = 1280,
        max_video_height: int = 720,
        membership_tier: str = "free",
        apply_lip_sync: bool = False,
        subtitles_only: bool = False,
    ) -> None:
        output_path: Path | None = None
        subtitle_path = self.storage_service.subtitle_path(job_id)
        lip_sync_video_path = self.storage_service.lip_sync_video_path(job_id)
        lip_sync_audio_path = self.storage_service.lip_sync_audio_path(job_id)
        try:
            await self.registry.update(
                job_id,
                status=JobStatus.PROCESSING,
                progress=15,
                message="Altyazılar kontrol edildi…" if subtitles_only else "Ses kayıtları kontrol edildi…",
            )
            video_path = self.storage_service.get_video_path(video_id)
            metadata = self.storage_service.get_video_metadata(video_id)
            duration = float(metadata["duration_seconds"])
            processing_video_path = video_path
            if apply_lip_sync:
                await self.registry.update(job_id, progress=28, message="Yüz analiz ediliyor…")
                await asyncio.to_thread(
                    self.ffmpeg_service.prepare_recording_audio,
                    recording_paths,
                    [(line.start, line.end) for line in lines],
                    lip_sync_audio_path,
                    duration,
                )
                await self.registry.update(
                    job_id,
                    progress=45,
                    message="Dudak senkronizasyonu uygulanıyor…",
                )
                processing_video_path = await self.lip_sync_service.apply_lip_sync(
                    video_path,
                    lip_sync_audio_path,
                    lip_sync_video_path,
                )
            self.subtitle_service.create_timeline_ass(
                lines=lines,
                duration_seconds=duration,
                output_path=subtitle_path,
                burn_subtitles=burn_subtitles,
            )
            await self.registry.update(job_id, progress=60, message="Altyazılar hazırlandı…")
            output_id, output_path = self.storage_service.new_output_path()
            await self.registry.update(
                job_id,
                progress=72,
                message="Kayıtlar videoya yerleştiriliyor…",
            )
            await asyncio.to_thread(
                self.ffmpeg_service.process_recordings,
                processing_video_path,
                recording_paths,
                [] if subtitles_only else [(line.start, line.end) for line in lines],
                subtitle_path,
                output_path,
                duration,
                mute_original_audio if not apply_lip_sync else True,
                bool(metadata.get("has_audio", False)) if not apply_lip_sync else False,
                max_video_width,
                max_video_height,
                add_watermark=(membership_tier != "vip")
            )
            await self.registry.update(job_id, progress=90, message="Video kaydediliyor…")
            from backend.services.storage_provider import STORAGE_UPLOAD_ERROR, get_storage_provider
            object_storage = get_storage_provider()
            if not object_storage.upload_file(output_path, output_path.name):
                raise RuntimeError(STORAGE_UPLOAD_ERROR)
            self.storage_service.register_output(
                output_id,
                {
                    "stored_filename": output_path.name,
                    "source_video_id": video_id,
                    "original_filename": metadata["original_filename"],
                    "job_id": job_id,
                    "mode": "subtitles_only" if subtitles_only else "user_voice",
                    "membership_tier": membership_tier,
                    "max_export_resolution": f"{max_video_width}x{max_video_height}",
                    "timeline": [line.model_dump() for line in lines],
                    "lip_sync_applied": apply_lip_sync,
                },
            )
            await self.registry.complete(
                job_id,
                output_id,
                object_storage.get_public_url(output_path.name),
            )
        except Exception as exc:
            logger.exception("Recording dubbing job %s failed: %s", job_id, exc)
            if output_path:
                output_path.unlink(missing_ok=True)
            await self.registry.fail(job_id, user_facing_job_error(exc))
        finally:
            subtitle_path.unlink(missing_ok=True)
            lip_sync_video_path.unlink(missing_ok=True)
            lip_sync_audio_path.unlink(missing_ok=True)
            for recording_path in recording_paths:
                recording_path.unlink(missing_ok=True)


job_registry = JobRegistry()
dubbing_job_service = DubbingJobService(job_registry)


def ensure_export_capacity() -> None:
    """Reject new exports while the export queue is full, before quotas are consumed."""

    if not dubbing_job_service.has_export_capacity():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=EXPORT_CAPACITY_ERROR,
            headers={"Retry-After": "60"},
        )
