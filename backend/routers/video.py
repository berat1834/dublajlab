from __future__ import annotations

import asyncio
import hashlib
import json
import logging
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse, RedirectResponse, Response
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.config import AUDIO_DIR, TEMP_DIR
from backend.models import AutoTimelineRequest, AutoTimelineResponse, TimelineSlot, UploadResponse, VoiceStyle
from backend.services.ffmpeg_service import FFmpegService, MediaProcessingError
from backend.services.file_storage import FileStorageService
from backend.services.template_service import TemplateCatalogError, TemplateService, scene_video_path
from backend.services.tts_service import TTSService, elevenlabs_api_key
from backend import models_db
from backend.routers.auth_router import get_current_user_optional
from backend.services.media_access import retention_has_expired
from backend.services.public_demo_service import resolve_media_request_policy
from backend.services.membership_service import has_active_vip
from backend.services import auto_timeline, weekly_dub_service
from backend.services.rate_limit_service import enforce_upload_limit, refund_uses


# Export işleri /api/jobs/* üzerinden kuyrukla çalışır; eski senkron
# /api/video/process uç noktaları kaldırıldı.
logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/video", tags=["video"])

storage_service = FileStorageService()
ffmpeg_service = FFmpegService()
tts_service = TTSService()
template_service = TemplateService()
VOICE_PREVIEW_TEXT = "Merhaba! DublajLab'de hikâyene kendi tarzımla ses vermeye hazırım!"
# The user waits for these; when one is slow, the next method places the lines instead.
SPEECH_ANALYSIS_TIMEOUT_SECONDS = 20.0
VISION_ANALYSIS_TIMEOUT_SECONDS = 40.0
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
    preview_path = AUDIO_DIR / f"voice-preview-{voice_style.value}-{provider}-v3.mp3"
    headers = {"Cache-Control": "public, max-age=86400, stale-while-revalidate=604800"}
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
                    detail="Ses önizlemesi şu anda hazırlanamadı. Tekrar dene.",
                ) from exc
            produced_by = tts_service.provider_of(preview_path)
            if produced_by is not None and produced_by != provider:
                # A fallback voice (ElevenLabs or Edge failed): serve it once and
                # do not cache it under the preferred provider's name.
                content = preview_path.read_bytes()
                preview_path.unlink(missing_ok=True)
                return Response(content, media_type="audio/mpeg", headers={"Cache-Control": "no-store"})
            if produced_by == "elevenlabs" and tts_service.last_elevenlabs_model:
                # Shows after a deployment which model the account accepts.
                headers["X-Voice-Model"] = tts_service.last_elevenlabs_model

    return FileResponse(
        preview_path,
        media_type="audio/mpeg",
        filename=f"dublajlab-{voice_style.value}-preview.mp3",
        content_disposition_type="inline",
        headers=headers,
    )


async def _speech_words(
    video_id: str,
    metadata: dict,
    current_user: models_db.User | None,
) -> list[auto_timeline.SpeechWord]:
    """Word timestamps of the video's speech; transcribed once and kept in the metadata.

    Only for active VIP accounts with an ElevenLabs key, because transcription
    costs ElevenLabs credits. Any failure means "no speech known".
    """

    if "speech_words" in metadata:
        return [auto_timeline.SpeechWord(*item) for item in metadata["speech_words"]]
    api_key = elevenlabs_api_key()
    if not api_key or not metadata.get("has_audio") or not has_active_vip(current_user):
        return []
    audio_path = TEMP_DIR / f"{video_id}-speech.mp3"
    try:
        video_path = storage_service.get_video_path(video_id)
        async with asyncio.timeout(SPEECH_ANALYSIS_TIMEOUT_SECONDS):
            await asyncio.to_thread(ffmpeg_service.extract_speech_audio, video_path, audio_path)
            words = await auto_timeline.transcribe_words(audio_path, api_key)
    except Exception as exc:  # STT is a best-effort hint; the estimate still works.
        logger.warning("Speech analysis failed for %s: %r", video_id, exc)
        return []
    finally:
        audio_path.unlink(missing_ok=True)
    metadata["speech_words"] = [[word.start, word.end, word.speaker] for word in words]
    storage_service.save_video_metadata(video_id, metadata)
    return words


async def _vision_slots(
    video_id: str,
    metadata: dict,
    lines: list[str],
    duration: float,
    current_user: models_db.User | None,
) -> list[tuple[float, float]] | None:
    """Gemini watches the clip and times the lines; VIP only, cached per lines + model."""

    api_key = auto_timeline.gemini_api_key()
    if not api_key or not has_active_vip(current_user):
        return None
    cache_key = hashlib.sha256(
        json.dumps([auto_timeline.gemini_model(), duration, lines], ensure_ascii=False).encode("utf-8")
    ).hexdigest()[:24]
    cache = metadata.setdefault("vision_slots", {})
    if cache_key in cache:
        return [tuple(slot) for slot in cache[cache_key]]
    analysis_path = TEMP_DIR / f"{video_id}-vision.mp4"
    try:
        video_path = storage_service.get_video_path(video_id)
        async with asyncio.timeout(VISION_ANALYSIS_TIMEOUT_SECONDS):
            await asyncio.to_thread(ffmpeg_service.make_analysis_video, video_path, analysis_path)
            slots = await auto_timeline.vision_slots(analysis_path, lines, duration, api_key)
    except Exception as exc:  # Vision is a best-effort hint; the estimate still works.
        logger.warning("Vision timing failed for %s: %r", video_id, exc)
        return None
    finally:
        analysis_path.unlink(missing_ok=True)
    if slots is None:
        return None
    cache[cache_key] = [list(slot) for slot in slots]
    if len(cache) > 20:
        cache.pop(next(iter(cache)))
    storage_service.save_video_metadata(video_id, metadata)
    return slots


@router.post("/auto-timeline", response_model=AutoTimelineResponse)
async def suggest_timeline(
    payload: AutoTimelineRequest,
    current_user: models_db.User | None = Depends(get_current_user_optional),
) -> AutoTimelineResponse:
    """Suggest a start/end time for every line: on the detected speech, or spread by length."""

    metadata = storage_service.get_video_metadata(payload.video_id)
    owner_id = metadata.get("owner_user_id")
    if owner_id and (current_user is None or current_user.id != owner_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video bulunamadı.")
    duration = float(metadata["duration_seconds"])

    words = await _speech_words(payload.video_id, metadata, current_user)
    utterances = auto_timeline.group_utterances(words)
    slots = auto_timeline.place_on_utterances(payload.lines, utterances, duration)
    method = "speech"
    if slots is None:
        slots = await _vision_slots(payload.video_id, metadata, payload.lines, duration, current_user)
        method = "vision"
    if slots is None:
        slots = auto_timeline.place_by_estimate(payload.lines, duration)
        method = "estimate"
    return AutoTimelineResponse(
        method=method,
        slots=[TimelineSlot(start=start, end=end) for start, end in slots],
    )


@router.post("/upload", response_model=UploadResponse, status_code=status.HTTP_201_CREATED)
async def upload_video(
    request: Request,
    file: UploadFile = File(...),
    current_user: models_db.User | None = Depends(get_current_user_optional),
) -> UploadResponse:
    media_policy = resolve_media_request_policy(current_user)
    ensure_media_tools()
    storage_service.ensure_free_space()
    upload_use = await enforce_upload_limit(request, current_user)
    try:
        video_id, path, size, original_filename = await storage_service.save_upload(
            file,
            media_policy.max_file_size_bytes,
        )
    except HTTPException:
        # A refused file (too big, not a video) does not count as an upload.
        await refund_uses([upload_use] if upload_use else [])
        raise
    try:
        info = await asyncio.to_thread(ffmpeg_service.probe, path)
        if info.duration_seconds > media_policy.max_video_duration_seconds:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=(
                    f"Video en fazla {int(media_policy.max_video_duration_seconds)} saniye olabilir. "
                    "Daha kısa bir video seç."
                ),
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
        await refund_uses([upload_use] if upload_use else [])
        raise
    except MediaProcessingError as exc:
        path.unlink(missing_ok=True)
        await refund_uses([upload_use] if upload_use else [])
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return UploadResponse(
        video_id=video_id,
        original_filename=original_filename,
        duration_seconds=round(info.duration_seconds, 2),
        size_bytes=size,
        preview_url=f"/api/video/preview/{video_id}",
    )


@router.post(
    "/from-scene/{template_id}",
    response_model=UploadResponse,
    status_code=status.HTTP_201_CREATED,
)
async def use_scene_video(
    template_id: str,
    request: Request,
    current_user: models_db.User | None = Depends(get_current_user_optional),
) -> UploadResponse:
    """Start a project with a ready-made scene, without the browser sending the video back."""

    resolve_media_request_policy(current_user)
    try:
        template = template_service.get_template(template_id)
    except TemplateCatalogError as exc:
        logger.error("Template catalog error: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Hazır sahneler şu an açılamıyor. Biraz sonra tekrar dene.",
        ) from exc
    source = scene_video_path(template) if template else None
    if source is None:
        # Clients answer this 404 by uploading the scene themselves.
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Hazır sahne bulunamadı.")
    ensure_media_tools()
    storage_service.ensure_free_space()
    upload_use = await enforce_upload_limit(request, current_user)
    path: Path | None = None
    try:
        video_id, path, size = await asyncio.to_thread(storage_service.copy_scene_video, source)
        info = await asyncio.to_thread(ffmpeg_service.probe, path)
        storage_service.save_video_metadata(
            video_id,
            {
                "stored_filename": path.name,
                "original_filename": source.name,
                "duration_seconds": info.duration_seconds,
                "size_bytes": size,
                "has_audio": info.has_audio,
                "owner_user_id": current_user.id if current_user else None,
            },
        )
    except (MediaProcessingError, OSError) as exc:
        logger.error("Scene %s could not be prepared: %r", template_id, exc)
        if path is not None:
            path.unlink(missing_ok=True)
        await refund_uses([upload_use] if upload_use else [])
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Sahne hazırlanamadı. Biraz sonra tekrar dene.",
        ) from exc

    return UploadResponse(
        video_id=video_id,
        original_filename=source.name,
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
    attachment: bool = False,
    db: Session = Depends(get_db),
    current_user: models_db.User | None = Depends(get_current_user_optional),
) -> FileResponse | RedirectResponse:
    safe_id = storage_service._validate_uuid(output_video_id, "Çıktı videosu")
    export = db.query(models_db.DubbingExport).filter(
        models_db.DubbingExport.output_video_id == safe_id
    ).first()
    project = None
    if export is not None:
        project = db.query(models_db.DubbingProject).filter(
            models_db.DubbingProject.id == export.project_id
        ).first()
        is_public = project is not None and weekly_dub_service.is_public(db, project)
        is_owner = bool(project and current_user and project.user_id == current_user.id)
        if not is_public and not is_owner:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Video bulunamadı ya da bu videoyu açma yetkin yok.",
            )
        if retention_has_expired(export.retention_expires_at):
            raise HTTPException(
                status_code=status.HTTP_410_GONE,
                detail="Videonun saklama süresi dolmuş.",
            )
    try:
        path = storage_service.get_output_path(safe_id)
        metadata = storage_service.get_output_metadata(safe_id)
        filename = storage_service.safe_download_name(
            project.title if project else metadata.get("original_filename", "meme")
        )
        return FileResponse(
            path,
            media_type="video/mp4",
            filename=filename,
            content_disposition_type="attachment" if attachment else "inline",
        )
    except HTTPException as local_error:
        from backend.services.storage_provider import get_storage_provider

        object_key = f"{safe_id}.mp4"
        provider = get_storage_provider()
        if provider.provider_name == "s3" and provider.file_exists(object_key):
            remote_url = provider.get_public_url(
                object_key,
                storage_service.safe_download_name(project.title if project else "dublajlab")
                if attachment
                else None,
            )
            if remote_url:
                return RedirectResponse(remote_url, status_code=307)
        raise local_error


def _media_type(path: Path) -> str:
    return {
        ".mp4": "video/mp4",
        ".mov": "video/quicktime",
        ".webm": "video/webm",
    }.get(path.suffix.lower(), "application/octet-stream")
