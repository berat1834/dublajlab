from __future__ import annotations

import asyncio

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse, RedirectResponse, Response
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.config import AUDIO_DIR
from backend.models import UploadResponse, VoiceStyle
from backend.services.ffmpeg_service import FFmpegService, MediaProcessingError
from backend.services.file_storage import FileStorageService
from backend.services.tts_service import TTSService, elevenlabs_api_key
from backend import models_db
from backend.routers.auth_router import get_current_user_optional
from backend.services.media_access import retention_has_expired
from backend.services.public_demo_service import resolve_media_request_policy


# Export işleri /api/jobs/* üzerinden kuyrukla çalışır; eski senkron
# /api/video/process uç noktaları kaldırıldı.
router = APIRouter(prefix="/api/video", tags=["video"])

storage_service = FileStorageService()
ffmpeg_service = FFmpegService()
tts_service = TTSService()
VOICE_PREVIEW_TEXT = "Merhaba! DublajLab'de hikâyene kendi tarzımla ses vermeye hazırım!"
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
async def preview_ai_voice(voice_style: VoiceStyle) -> FileResponse | Response:
    """Return a cached, quota-free sample for one of the preset AI voices."""

    # The cache file is per preferred provider, so adding an ElevenLabs key
    # replaces old Edge/gTTS samples instead of serving them forever.
    provider = "elevenlabs" if elevenlabs_api_key() else "edge"
    preview_path = AUDIO_DIR / f"voice-preview-{voice_style.value}-{provider}-v2.mp3"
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
            produced_by = tts_service.provider_of(preview_path)
            if produced_by is not None and produced_by != provider:
                # A fallback voice (ElevenLabs or Edge failed): serve it once and
                # do not cache it under the preferred provider's name.
                content = preview_path.read_bytes()
                preview_path.unlink(missing_ok=True)
                return Response(content, media_type="audio/mpeg", headers={"Cache-Control": "no-store"})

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
