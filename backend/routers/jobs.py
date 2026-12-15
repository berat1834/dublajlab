from __future__ import annotations

import asyncio
import json
import logging
import re
from pathlib import Path

from fastapi import (
    APIRouter,
    BackgroundTasks,
    File,
    Form,
    HTTPException,
    Request,
    UploadFile,
    status,
    Depends,
)
from sqlalchemy.orm import Session
from backend.database import get_db, SessionLocal
import backend.models_db as models_db
from backend.routers.auth_router import get_current_user, get_current_user_optional
from pydantic import TypeAdapter, ValidationError

from backend.models import DubbingLine, JobResponse, ProcessRequest, SubtitleProcessRequest
from backend.services.ffmpeg_service import MediaProcessingError
from backend.services.job_service import (
    dubbing_job_service,
    ensure_export_capacity,
    job_registry,
)
from backend.services.rate_limit_service import (
    AI_DUB_NAMESPACE,
    QuotaUse,
    enforce_beta_ai_limit,
    enforce_public_demo_export_limit,
    refund_uses,
)
from backend.services.membership_service import has_active_vip, require_active_vip
from backend.services.public_demo_service import resolve_media_request_policy
from backend import config as app_config
from backend.services.template_service import TemplateCatalogError, TemplateService, with_scene_voices
from backend.services.timeline_validation import TIMELINE_OVERLAP_ERROR, timeline_has_overlaps

router = APIRouter(prefix="/api/jobs", tags=["jobs"])
logger = logging.getLogger(__name__)

from datetime import datetime, timedelta, timezone

# Clients see the duration rounded to 2 decimals, so a line that ends exactly at
# the end of the video may be up to 5 ms "too late". It is clamped right after.
TIMELINE_DURATION_EPSILON_SECONDS = 0.006
LIP_SYNC_VIP_REQUIRED_ERROR = "Bu özellik yalnızca VIP üyelere açık."
TIMELINE_DURATION_ERROR = (
    "Son replik videodan sonra bitiyor. "
    "Son repliği video bitmeden bitir."
)
timeline_adapter = TypeAdapter(list[DubbingLine])
template_service = TemplateService()


def validated_template(template_id: str | None):
    if not template_id:
        return None
    try:
        template = template_service.get_template(template_id)
    except TemplateCatalogError as exc:
        logger.error("Template catalog error: %s", exc)
        raise HTTPException(
            status_code=500, detail="Hazır sahneler şu an açılamıyor. Biraz sonra tekrar dene."
        ) from exc
    if template is None:
        raise HTTPException(status_code=422, detail="Hazır sahne kimliği geçersiz.")
    return template

def title_from_filename(metadata: dict, fallback: str) -> str:
    """'adalar_vapuru.mp4' is shown to everyone as 'adalar vapuru'; the owner can rename it."""
    stem = re.sub(r"\.(mp4|mov|webm)$", "", str(metadata.get("original_filename") or ""), flags=re.IGNORECASE)
    return " ".join(stem.replace("_", " ").split())[:100] or fallback


def get_retention_date(membership_tier: str) -> datetime:
    if membership_tier == "vip":
        return datetime.now(timezone.utc) + timedelta(days=30)
    return datetime.now(timezone.utc) + timedelta(hours=24)

def _finalize_project(
    project_id: str,
    job: JobResponse | None,
    membership_tier: str,
) -> None:
    """Export bitince projeyi tamamlandı ya da başarısız olarak işaretler.

    İş bulunamazsa ya da hâlâ bitmemiş görünüyorsa proje başarısız sayılır; proje
    hiçbir koşulda "processing" durumunda bırakılmaz.
    """
    db = SessionLocal()
    try:
        project = db.query(models_db.DubbingProject).filter(models_db.DubbingProject.id == project_id).first()
        if project is None:
            return
        if job and job.status == "completed" and job.output_video_id:
            project.status = "completed"
            db.add(models_db.DubbingExport(
                project_id=project_id,
                output_video_id=job.output_video_id,
                download_url=job.download_url,
                retention_expires_at=get_retention_date(membership_tier),
            ))
        else:
            project.status = "failed"
        db.commit()
    finally:
        db.close()


async def _run_and_finalize(job_id: str, project_id: str | None, membership_tier: str, run) -> None:
    try:
        await run()
    finally:
        # İş beklenmedik biçimde çökse bile proje kaydı kapatılır.
        if project_id:
            _finalize_project(project_id, await job_registry.get(job_id), membership_tier)


async def _give_back_if_failed(job_id: str, uses: list[QuotaUse] | None, *, paid_voice: bool = False) -> None:
    """A dub that failed on the server does not use up the day's video or AI uses."""
    if uses:
        job = await job_registry.get(job_id)
        if job is None or job.status != "completed":
            if paid_voice:
                # ElevenLabs was already paid for; giving the AI use back would let
                # a broken video spend the monthly voice budget again and again.
                uses = [use for use in uses if use[1] != AI_DUB_NAMESPACE]
            await refund_uses(uses)
    await job_registry.forget_refunds(job_id)


async def run_ai_job_with_db(
    job_id: str,
    payload: ProcessRequest,
    project_id: str | None = None,
    membership_tier: str = "vip",
    refunds: list[QuotaUse] | None = None,
):
    try:
        await _run_and_finalize(
            job_id,
            project_id,
            membership_tier,
            lambda: dubbing_job_service.run_ai_job(job_id, payload, membership_tier),
        )
    finally:
        await _give_back_if_failed(
            job_id, refunds, paid_voice=dubbing_job_service.used_paid_voice(job_id)
        )


async def run_recording_job_with_db(
    job_id: str,
    video_id: str,
    lines: list[DubbingLine],
    recording_paths: list[Path],
    mute_original: bool,
    burn_subtitles: bool,
    project_id: str | None = None,
    max_video_width: int = 1280,
    max_video_height: int = 720,
    membership_tier: str = "free",
    apply_lip_sync: bool = False,
    subtitles_only: bool = False,
    refunds: list[QuotaUse] | None = None,
):
    try:
        await _run_and_finalize(
            job_id,
            project_id,
            membership_tier,
            lambda: dubbing_job_service.run_recording_job(
                job_id,
                video_id,
                lines,
                recording_paths,
                mute_original,
                burn_subtitles,
                max_video_width,
                max_video_height,
                membership_tier,
                apply_lip_sync,
                subtitles_only,
            ),
        )
    finally:
        await _give_back_if_failed(job_id, refunds)


# No dub takes this long; a project still "processing" after it lost its process.
STALE_PROJECT_AGE = timedelta(minutes=30)
JOB_SWEEP_INTERVAL_SECONDS = 60


def fail_interrupted_projects(stale_after: timedelta = STALE_PROJECT_AGE) -> int:
    """Marks projects whose dub was cut off (process stopped) as failed.

    Not every "processing" project at startup is dead: during a deploy the previous
    process keeps running and finishes its dubs, so only old ones are closed.
    """
    cutoff = datetime.now(timezone.utc) - stale_after
    db = SessionLocal()
    try:
        count = (
            db.query(models_db.DubbingProject)
            .filter(
                models_db.DubbingProject.status == "processing",
                models_db.DubbingProject.updated_at <= cutoff,
            )
            .update({models_db.DubbingProject.status: "failed"}, synchronize_session=False)
        )
        db.commit()
        return count
    finally:
        db.close()


async def sweep_interrupted_jobs() -> None:
    """Closes dubs whose process died, so nobody waits forever and uses come back."""
    await job_registry.heartbeat()
    jobs_failed = await job_registry.recover_interrupted_jobs()
    projects_failed = await asyncio.to_thread(fail_interrupted_projects)
    if jobs_failed or projects_failed:
        logger.warning(
            "Closed %s interrupted job(s) and %s interrupted project(s).",
            jobs_failed,
            projects_failed,
        )


async def run_job_sweeper(interval: float = JOB_SWEEP_INTERVAL_SECONDS) -> None:
    while True:
        try:
            await sweep_interrupted_jobs()
        except Exception:
            logger.exception("Interrupted job sweep failed; it will be retried.")
        await asyncio.sleep(interval)


def ensure_media_tools() -> None:
    try:
        dubbing_job_service.ffmpeg_service.ensure_available()
    except MediaProcessingError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc


def ensure_video_owner(metadata: dict, current_user: models_db.User | None) -> None:
    """Giriş yapmış bir hesabın yüklediği video yalnızca o hesapla export edilebilir.

    Anonim yüklemeler (sahibi olmayan) kimlikle (UUID) erişilebilir kalır.
    """
    owner_id = metadata.get("owner_user_id")
    if owner_id and (current_user is None or current_user.id != owner_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video bulunamadı.")


def enforce_lip_sync_vip(
    apply_lip_sync: bool,
    current_user: models_db.User | None,
) -> None:
    if not apply_lip_sync:
        return

    is_available, unavailable_reason = app_config.lip_sync_availability()
    if not is_available:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=unavailable_reason,
        )

    if not has_active_vip(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=LIP_SYNC_VIP_REQUIRED_ERROR,
        )


def validate_recording_timeline(
    timeline: str,
    recording_ids: str,
    duration: float,
    burn_subtitles: bool = True,
) -> tuple[list[DubbingLine], list[str]]:
    try:
        lines = timeline_adapter.validate_json(timeline)
        parsed_recording_ids = json.loads(recording_ids)
    except (ValidationError, json.JSONDecodeError, TypeError):
        raise HTTPException(
            status_code=422,
            detail="Replikler okunamadı. Sayfayı yenileyip tekrar dene.",
        ) from None

    if not isinstance(parsed_recording_ids, list) or not all(
        isinstance(item, str) for item in parsed_recording_ids
    ):
        raise HTTPException(status_code=422, detail="Ses kayıtları okunamadı. Sayfayı yenileyip tekrar dene.")
    if not 1 <= len(lines) <= 20:
        raise HTTPException(status_code=422, detail="1 ile 20 arasında replik ekle.")
    if burn_subtitles and any(not line.text for line in lines):
        raise HTTPException(
            status_code=422,
            detail="Altyazı gömülürken replik metni boş bırakılamaz.",
        )
    line_ids = [line.id for line in lines]
    if len(set(line_ids)) != len(line_ids):
        raise HTTPException(status_code=422, detail="Replikler karıştı. Sayfayı yenileyip tekrar dene.")
    if parsed_recording_ids != line_ids:
        raise HTTPException(
            status_code=422,
            detail="Her replik için sıralı bir ses kaydı gönderilmelidir.",
        )
    if any(line.end <= line.start for line in lines):
        raise HTTPException(
            status_code=422,
            detail="Replik bitişi başlangıcından sonra olmalıdır.",
        )
    if timeline_has_overlaps(lines):
        raise HTTPException(status_code=422, detail=TIMELINE_OVERLAP_ERROR)
    if any(
        line.end > duration + TIMELINE_DURATION_EPSILON_SECONDS for line in lines
    ):
        raise HTTPException(status_code=422, detail=TIMELINE_DURATION_ERROR)

    normalized_lines = [
        line.model_copy(update={"end": min(line.end, duration)}) for line in lines
    ]
    return normalized_lines, parsed_recording_ids


@router.post(
    "/dubbing-ai",
    response_model=JobResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def create_ai_job(
    request: Request,
    payload: ProcessRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: models_db.User = Depends(get_current_user)
) -> JobResponse:
    template = validated_template(payload.template_id)
    if template and payload.timeline:
        payload = payload.model_copy(update={"timeline": with_scene_voices(template, payload.timeline)})
    enforce_lip_sync_vip(payload.apply_lip_sync, current_user)
    vip_enabled = has_active_vip(current_user)
    if not app_config.is_beta_access():
        require_active_vip(current_user)
    ensure_media_tools()
    dubbing_job_service.storage_service.get_video_path(payload.video_id)
    metadata = dubbing_job_service.storage_service.get_video_metadata(payload.video_id)
    ensure_video_owner(metadata, current_user)
    ensure_export_capacity()
    uses: list[QuotaUse] = []
    if not vip_enabled:
        uses.append(await enforce_beta_ai_limit(current_user))
    try:
        export_use = await enforce_public_demo_export_limit(request, current_user)
        if export_use:
            uses.append(export_use)
        job = await job_registry.create("AI dublaj sıraya alındı.")
        await job_registry.remember_refunds(job.job_id, uses)

        project_id = None
        if current_user:
            project = models_db.DubbingProject(
                user_id=current_user.id,
                source_type="template" if template else "upload",
                template_id=template.id if template else None,
                title=template.title if template else title_from_filename(metadata, "AI Dublaj Projesi"),
                duration_seconds=str(metadata.get("duration_seconds", "")),
                status="processing"
            )
            db.add(project)
            db.commit()
            db.refresh(project)
            project_id = project.id
    except BaseException:
        # No dub was started, so the uses taken above are given back
        # (e.g. the daily export limit was already reached).
        await refund_uses(uses)
        raise

    background_tasks.add_task(
        run_ai_job_with_db,
        job.job_id,
        payload,
        project_id,
        "vip" if vip_enabled else "free",
        refunds=uses,
    )
    return job


@router.post(
    "/dubbing-subtitles",
    response_model=JobResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def create_subtitle_job(
    request: Request,
    payload: SubtitleProcessRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: models_db.User | None = Depends(get_current_user_optional),
) -> JobResponse:
    template = validated_template(payload.template_id)
    ensure_media_tools()
    storage = dubbing_job_service.storage_service
    storage.get_video_path(payload.video_id)
    metadata = storage.get_video_metadata(payload.video_id)
    ensure_video_owner(metadata, current_user)
    duration = float(metadata["duration_seconds"])
    if timeline_has_overlaps(payload.timeline):
        raise HTTPException(status_code=422, detail=TIMELINE_OVERLAP_ERROR)
    if any(line.end > duration + TIMELINE_DURATION_EPSILON_SECONDS for line in payload.timeline):
        raise HTTPException(status_code=422, detail=TIMELINE_DURATION_ERROR)
    lines = [line.model_copy(update={"end": min(line.end, duration)}) for line in payload.timeline]
    ensure_export_capacity()
    export_use = await enforce_public_demo_export_limit(request, current_user)
    uses = [export_use] if export_use else []
    job = await job_registry.create("Altyazılı video sıraya alındı.")
    await job_registry.remember_refunds(job.job_id, uses)

    vip_enabled = has_active_vip(current_user)
    max_video_width = 1920 if vip_enabled else 1280
    max_video_height = 1080 if vip_enabled else 720
    membership_tier = "vip" if vip_enabled else "free"
    project_id = None
    if current_user:
        project = models_db.DubbingProject(
            user_id=current_user.id,
            source_type="template" if template else "upload",
            template_id=template.id if template else None,
            title=template.title if template else title_from_filename(metadata, "Altyazı Projesi"),
            duration_seconds=str(metadata.get("duration_seconds", "")),
            status="processing",
        )
        db.add(project)
        db.commit()
        db.refresh(project)
        project_id = project.id

    background_tasks.add_task(
        run_recording_job_with_db,
        job.job_id,
        payload.video_id,
        lines,
        [],
        payload.mute_original_audio,
        True,
        project_id,
        max_video_width,
        max_video_height,
        membership_tier,
        False,
        True,
        refunds=uses,
    )
    return job


@router.post(
    "/dubbing-recordings",
    response_model=JobResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def create_recording_job(
    request: Request,
    background_tasks: BackgroundTasks,
    video_id: str = Form(...),
    timeline: str = Form(...),
    recording_ids: str = Form(...),
    mute_original_audio: bool = Form(True),
    burn_subtitles: bool = Form(True),
    apply_lip_sync: bool = Form(False),
    template_id: str | None = Form(None),
    recordings: list[UploadFile] = File(...),
    db: Session = Depends(get_db),
    current_user: models_db.User | None = Depends(get_current_user_optional)
) -> JobResponse:
    template = validated_template(template_id)
    media_policy = resolve_media_request_policy(current_user)
    enforce_lip_sync_vip(apply_lip_sync, current_user)
    ensure_media_tools()
    storage = dubbing_job_service.storage_service
    storage.get_video_path(video_id)
    metadata = storage.get_video_metadata(video_id)
    ensure_video_owner(metadata, current_user)
    lines, parsed_recording_ids = validate_recording_timeline(
        timeline,
        recording_ids,
        float(metadata["duration_seconds"]),
        burn_subtitles,
    )
    ensure_export_capacity()
    export_use = await enforce_public_demo_export_limit(request, current_user)
    uses = [export_use] if export_use else []
    job = await job_registry.create("Ses kayıtların sıraya alındı.")
    await job_registry.remember_refunds(job.job_id, uses)

    project_id = None
    vip_enabled = has_active_vip(current_user)
    max_video_width = 1920 if vip_enabled else 1280
    max_video_height = 1080 if vip_enabled else 720
    membership_tier = "vip" if vip_enabled else "free"
    if current_user:
        project = models_db.DubbingProject(
            user_id=current_user.id,
            source_type="template" if template else "upload",
            template_id=template.id if template else None,
            title=template.title if template else title_from_filename(metadata, "Kayıt Dublaj Projesi"),
            duration_seconds=str(metadata.get("duration_seconds", "")),
            status="processing"
        )
        db.add(project)
        db.commit()
        db.refresh(project)
        project_id = project.id

    recording_paths: list[Path] = []
    try:
        recording_paths = await storage.save_recordings(
            recordings,
            parsed_recording_ids,
            job.job_id,
            media_policy.max_recording_size_bytes,
        )
    except Exception as exc:
        await job_registry.fail(job.job_id, str(exc) or "Ses kayıtları kaydedilemedi.")
        # The recordings were refused (too big, wrong format): no video was made.
        await refund_uses(uses)
        await job_registry.forget_refunds(job.job_id)
        if project_id:
            db_project = db.query(models_db.DubbingProject).filter(models_db.DubbingProject.id == project_id).first()
            if db_project:
                db_project.status = "failed"
                db.commit()
        raise
    background_tasks.add_task(
        run_recording_job_with_db,
        job.job_id,
        video_id,
        lines,
        recording_paths,
        mute_original_audio,
        burn_subtitles,
        project_id,
        max_video_width,
        max_video_height,
        membership_tier,
        apply_lip_sync,
        refunds=uses,
    )
    return job


@router.get("/{job_id}", response_model=JobResponse)
async def get_job(job_id: str) -> JobResponse:
    job = await job_registry.get(job_id)
    if job is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Bu dublaj işi bulunamadı. Sayfayı yenileyip tekrar dene.",
        )
    return job
