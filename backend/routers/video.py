from __future__ import annotations

import asyncio
import json
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse, RedirectResponse
from pydantic import TypeAdapter, ValidationError
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.config import AUDIO_DIR
from backend.models import DubbingLine, ProcessRequest, ProcessResponse, UploadResponse, VoiceStyle
from backend.services.ffmpeg_service import FFmpegService, MediaProcessingError
from backend.services.file_storage import FileStorageService
from backend.services.job_service import dubbing_job_service, ensure_export_capacity
from backend.services.rate_limit_service import enforce_public_demo_export_limit
from backend.services.subtitle_service import SubtitleService
from backend.services.tts_service import TTSService
from backend import models_db
from backend.routers.auth_router import get_current_user, get_current_user_optional
from backend.services.membership_service import require_active_vip
from backend.services.media_access import retention_has_expired
from backend.services.public_demo_service import resolve_media_request_policy
from backend.services.timeline_validation import TIMELINE_OVERLAP_ERROR, timeline_has_overlaps


router = APIRouter(prefix="/api/video", tags=["video"])

TIMELINE_DURATION_EPSILON_SECONDS = 0.01
TIMELINE_DURATION_ERROR = (
    "Replik bitiş zamanı video süresini aşıyor. "
    "Lütfen son repliği video bitişinden önce tamamlayın."
)
storage_service = FileStorageService()
ffmpeg_service = FFmpegService()
tts_service = TTSService()
subtitle_service = SubtitleService()
timeline_adapter = TypeAdapter(list[DubbingLine])
VOICE_PREVIEW_TEXT = "Merhaba! DublajLab'de hikâyene kendi tarzımla ses vermeye hazırım."
voice_preview_locks = {style: asyncio.Lock() for style in VoiceStyle}


def ensure_media_tools() -> None:
    try:
        ffmpeg_service.ensure_available()
    except MediaProcessingError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc


@router.get("/voice-preview/{voice_style}", response_model=None)
async def preview_ai_voice(voice_style: VoiceStyle) -> FileResponse:
    """Return a cached, quota-free sample for one of the preset AI voices."""

    preview_path = AUDIO_DIR / f"voice-preview-{voice_style.value}.mp3"
    lock = voice_preview_locks[voice_style]
    async with lock:
        if not preview_path.is_file() or preview_path.stat().st_size == 0:
            try:
                await tts_service.generate_voiceover(
                    VOICE_PREVIEW_TEXT,
                    voice_style,
                    preview_path,
                )
            except RuntimeError as exc:
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail="Ses önizlemesi şu anda hazırlanamadı. Lütfen tekrar deneyin.",
                ) from exc

    return FileResponse(
        preview_path,
        media_type="audio/mpeg",
        filename=f"dublajlab-{voice_style.value}-preview.mp3",
        content_disposition_type="inline",
        headers={"Cache-Control": "public, max-age=86400, stale-while-revalidate=604800"},
    )


@router.post("/upload", response_model=UploadResponse, status_code=status.HTTP_201_CREATED)
async def upload_video(
    file: UploadFile = File(...),
    current_user: models_db.User | None = Depends(get_current_user_optional),
) -> UploadResponse:
    media_policy = resolve_media_request_policy(current_user)
    ensure_media_tools()
    video_id, path, size, original_filename = await storage_service.save_upload(
        file,
        media_policy.max_file_size_bytes,
    )
    try:
        info = await asyncio.to_thread(ffmpeg_service.probe, path)
        if info.duration_seconds > media_policy.max_video_duration_seconds:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="Video süresi izin verilen sınırı aşıyor.",
            )
        storage_service.save_video_metadata(
            video_id,
            {
                "stored_filename": path.name,
                "original_filename": original_filename,
                "duration_seconds": info.duration_seconds,
                "size_bytes": size,
                "has_audio": info.has_audio,
                "owner_user_id": current_user.id if current_user else None,
            },
        )
    except HTTPException:
        path.unlink(missing_ok=True)
        raise
    except MediaProcessingError as exc:
        path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return UploadResponse(
        video_id=video_id,
        original_filename=original_filename,
        duration_seconds=round(info.duration_seconds, 2),
        size_bytes=size,
        preview_url=f"/api/video/preview/{video_id}",
    )


@router.post("/process", response_model=ProcessResponse)
async def process_video(
    request: Request,
    payload: ProcessRequest,
    current_user: models_db.User = Depends(get_current_user),
) -> ProcessResponse:
    require_active_vip(current_user)
    ensure_media_tools()
    video_path = storage_service.get_video_path(payload.video_id)
    metadata = storage_service.get_video_metadata(payload.video_id)
    ensure_export_capacity()
    await enforce_public_demo_export_limit(request, current_user)
    job_id = str(uuid4())
    audio_path = storage_service.audio_path(job_id)
    subtitle_path = storage_service.subtitle_path(job_id)
    output_id, output_path = storage_service.new_output_path()

    try:
        await tts_service.generate_voiceover(
            payload.text,
            payload.voice_style,
            audio_path,
        )
        subtitle_service.create_ass(
            text=payload.text,
            duration_seconds=float(metadata["duration_seconds"]),
            output_path=subtitle_path,
            burn_subtitles=payload.burn_subtitles,
        )
        async with dubbing_job_service.export_slots.slot():
            await asyncio.to_thread(
                ffmpeg_service.process_video,
                video_path,
                audio_path,
                subtitle_path,
                output_path,
                float(metadata["duration_seconds"]),
                payload.mute_original_audio,
                bool(metadata.get("has_audio", False)),
                1920,
                1080,
            )
        download_url = _publish_output(output_path, output_id)
        storage_service.register_output(
            output_id,
            {
                "stored_filename": output_path.name,
                "source_video_id": payload.video_id,
                "original_filename": metadata["original_filename"],
                "job_id": job_id,
            },
        )
    except (MediaProcessingError, RuntimeError) as exc:
        output_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    finally:
        audio_path.unlink(missing_ok=True)
        subtitle_path.unlink(missing_ok=True)

    return ProcessResponse(
        job_id=job_id,
        status="completed",
        output_video_id=output_id,
        download_url=download_url,
    )


@router.post("/process-recordings", response_model=ProcessResponse)
async def process_recordings(
    request: Request,
    video_id: str = Form(...),
    timeline: str = Form(...),
    recording_ids: str = Form(...),
    mute_original_audio: bool = Form(True),
    burn_subtitles: bool = Form(True),
    recordings: list[UploadFile] = File(...),
    current_user: models_db.User | None = Depends(get_current_user_optional),
) -> ProcessResponse:
    media_policy = resolve_media_request_policy(current_user)
    ensure_media_tools()
    video_path = storage_service.get_video_path(video_id)
    metadata = storage_service.get_video_metadata(video_id)
    duration = float(metadata["duration_seconds"])

    try:
        lines = timeline_adapter.validate_json(timeline)
        parsed_recording_ids = json.loads(recording_ids)
    except (ValidationError, json.JSONDecodeError, TypeError):
        raise HTTPException(
            status_code=422,
            detail="Replik zaman çizelgesi geçersiz.",
        ) from None

    if not isinstance(parsed_recording_ids, list) or not all(
        isinstance(item, str) for item in parsed_recording_ids
    ):
        raise HTTPException(status_code=422, detail="Ses kaydı kimlikleri geçersiz.")
    if not 1 <= len(lines) <= 20:
        raise HTTPException(status_code=422, detail="1 ile 20 arasında replik ekleyin.")
    if burn_subtitles and any(not line.text for line in lines):
        raise HTTPException(
            status_code=422,
            detail="Altyazı gömülürken replik metni boş bırakılamaz.",
        )

    line_ids = [line.id for line in lines]
    if len(set(line_ids)) != len(line_ids):
        raise HTTPException(status_code=422, detail="Replik kimlikleri benzersiz olmalıdır.")
    if parsed_recording_ids != line_ids:
        raise HTTPException(
            status_code=422,
            detail="Her replik için sıralı bir ses kaydı gönderilmelidir.",
        )
    for line in lines:
        if line.end <= line.start:
            raise HTTPException(
                status_code=422,
                detail=f"'{line.text}' repliğinin bitişi başlangıcından sonra olmalıdır.",
            )
        if line.end > duration + TIMELINE_DURATION_EPSILON_SECONDS:
            raise HTTPException(
                status_code=422,
                detail=TIMELINE_DURATION_ERROR,
            )

    if timeline_has_overlaps(lines):
        raise HTTPException(status_code=422, detail=TIMELINE_OVERLAP_ERROR)

    lines = [
        line.model_copy(update={"end": min(line.end, duration)}) for line in lines
    ]

    ensure_export_capacity()
    await enforce_public_demo_export_limit(request, current_user)
    job_id = str(uuid4())
    subtitle_path = storage_service.subtitle_path(job_id)
    output_id, output_path = storage_service.new_output_path()
    recording_paths: list[Path] = []
    try:
        recording_paths = await storage_service.save_recordings(
            recordings,
            parsed_recording_ids,
            job_id,
            media_policy.max_recording_size_bytes,
        )
        subtitle_service.create_timeline_ass(
            lines=lines,
            duration_seconds=duration,
            output_path=subtitle_path,
            burn_subtitles=burn_subtitles,
        )
        async with dubbing_job_service.export_slots.slot():
            await asyncio.to_thread(
                ffmpeg_service.process_recordings,
                video_path,
                recording_paths,
                [(line.start, line.end) for line in lines],
                subtitle_path,
                output_path,
                duration,
                mute_original_audio,
                bool(metadata.get("has_audio", False)),
                1280,
                720,
            )
        download_url = _publish_output(output_path, output_id)
        storage_service.register_output(
            output_id,
            {
                "stored_filename": output_path.name,
                "source_video_id": video_id,
                "original_filename": metadata["original_filename"],
                "job_id": job_id,
                "mode": "user_voice",
                "timeline": [line.model_dump() for line in lines],
            },
        )
    except HTTPException:
        output_path.unlink(missing_ok=True)
        raise
    except (MediaProcessingError, RuntimeError) as exc:
        output_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    finally:
        subtitle_path.unlink(missing_ok=True)
        for recording_path in recording_paths:
            recording_path.unlink(missing_ok=True)

    return ProcessResponse(
        job_id=job_id,
        status="completed",
        output_video_id=output_id,
        download_url=download_url,
    )


@router.get("/preview/{video_id}")
async def preview_video(video_id: str) -> FileResponse:
    path = storage_service.get_video_path(video_id)
    return FileResponse(path, media_type=_media_type(path), content_disposition_type="inline")


@router.get("/download/{output_video_id}", response_model=None)
async def download_video(
    output_video_id: str,
    db: Session = Depends(get_db),
    current_user: models_db.User | None = Depends(get_current_user_optional),
) -> FileResponse | RedirectResponse:
    safe_id = storage_service._validate_uuid(output_video_id, "Çıktı videosu")
    export = db.query(models_db.DubbingExport).filter(
        models_db.DubbingExport.output_video_id == safe_id
    ).first()
    if export is not None:
        project = db.query(models_db.DubbingProject).filter(
            models_db.DubbingProject.id == export.project_id
        ).first()
        is_public = bool(
            project
            and project.visibility == "public"
            and project.status == "completed"
            and project.moderation_status == "visible"
        )
        is_owner = bool(project and current_user and project.user_id == current_user.id)
        if not is_public and not is_owner:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Video bulunamadı veya bu videoya erişim yetkiniz yok.",
            )
        if retention_has_expired(export.retention_expires_at):
            raise HTTPException(
                status_code=status.HTTP_410_GONE,
                detail="Videonun saklama süresi dolmuş.",
            )
    try:
        path = storage_service.get_output_path(safe_id)
        metadata = storage_service.get_output_metadata(safe_id)
        filename = storage_service.safe_download_name(metadata.get("original_filename", "meme"))
        return FileResponse(
            path,
            media_type="video/mp4",
            filename=filename,
            content_disposition_type="inline",
        )
    except HTTPException as local_error:
        from backend.services.storage_provider import get_storage_provider

        object_key = f"{safe_id}.mp4"
        provider = get_storage_provider()
        if provider.provider_name == "s3" and provider.file_exists(object_key):
            remote_url = provider.get_public_url(object_key)
            if remote_url:
                return RedirectResponse(remote_url, status_code=307)
        raise local_error


def _media_type(path: Path) -> str:
    return {
        ".mp4": "video/mp4",
        ".mov": "video/quicktime",
        ".webm": "video/webm",
    }.get(path.suffix.lower(), "application/octet-stream")


def _publish_output(output_path: Path, output_id: str) -> str:
    from backend.services.storage_provider import STORAGE_UPLOAD_ERROR, get_storage_provider

    provider = get_storage_provider()
    if not provider.upload_file(output_path, output_path.name):
        raise RuntimeError(STORAGE_UPLOAD_ERROR)
    return provider.get_public_url(output_path.name) or f"/api/video/download/{output_id}"
