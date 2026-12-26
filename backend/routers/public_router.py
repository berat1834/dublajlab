from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, status
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from typing import List, Literal

from backend.database import get_db
import backend.models_db as models_db
import backend.schemas as schemas
from backend.services import block_service, report_service, weekly_dub_service
from backend.services.file_storage import FileStorageService
from backend.routers.auth_router import get_current_user, get_current_user_optional
from backend.services.storage_provider import existing_files, get_storage_provider
from backend.services.media_access import retention_has_expired
from backend.config import public_demo_policy
from backend.services.auth_rate_limit_service import comment_burst_limiter
from backend.services.rate_limit_service import export_rate_limiter, resolve_client_ip

router = APIRouter(prefix="/api/public", tags=["public"])
storage = FileStorageService()

PUBLIC_DUBS_DEFAULT_LIMIT = 24
PUBLIC_DUBS_MAX_LIMIT = 50
DAILY_COMMENT_LIMIT = 100


def _viewer_key(request: Request, current_user: models_db.User | None) -> str:
    if current_user:
        return f"user:{current_user.id}"
    return f"ip:{resolve_client_ip(request, public_demo_policy().trust_proxy_headers)}"

def get_optional_user(request: Request, db: Session = Depends(get_db)):
    try:
        return get_current_user_optional(request=request, db=db)
    except HTTPException:
        return None

def _dub_responses(
    db: Session, rows: list, current_user: models_db.User | None
) -> List[schemas.PublicDubResponse]:
    """Card data for (project, owner) rows, with a fixed number of queries per page."""
    if not rows:
        return []
    project_ids = [project.id for project, _ in rows]
    latest_exports: dict[str, models_db.DubbingExport] = {}
    for export in db.query(models_db.DubbingExport).filter(
        models_db.DubbingExport.project_id.in_(project_ids)
    ).order_by(models_db.DubbingExport.created_at.desc()):
        latest_exports.setdefault(export.project_id, export)
    like_counts = dict(
        db.query(models_db.DubbingLike.project_id, func.count(models_db.DubbingLike.id))
        .filter(models_db.DubbingLike.project_id.in_(project_ids))
        .group_by(models_db.DubbingLike.project_id)
        .all()
    )
    liked_ids: set[str] = set()
    if current_user:
        liked_ids = {
            project_id for (project_id,) in db.query(models_db.DubbingLike.project_id).filter(
                models_db.DubbingLike.project_id.in_(project_ids),
                models_db.DubbingLike.user_id == current_user.id,
            )
        }
    comment_counts, top_comments = weekly_dub_service.comment_summaries(
        db, project_ids, block_service.blocked_ids(db, current_user)
    )

    provider = get_storage_provider()
    filenames: dict[str, str] = {}
    for project, _ in rows:
        export = latest_exports.get(project.id)
        if not export or not export.output_video_id or retention_has_expired(export.retention_expires_at):
            continue
        filename = f"{export.output_video_id}.mp4"
        try:
            meta = storage.get_output_metadata(export.output_video_id)
            filename = str(meta.get("stored_filename") or filename)
        except HTTPException:
            if provider.provider_name != "s3":
                continue
        filenames[project.id] = filename

    available = existing_files(provider, list(filenames.values()))
    result = []
    for project, user in rows:
        filename = filenames.get(project.id)
        if filename not in available:
            continue
        download_url = provider.get_public_url(filename)
        if not download_url:
            continue
        top = top_comments.get(project.id)
        result.append(schemas.PublicDubResponse(
            project_id=project.id,
            user_id=user.id,
            is_mine=current_user is not None and user.id == current_user.id,
            title=project.title,
            display_name=user.display_name,
            created_at=project.created_at,
            duration_seconds=project.duration_seconds,
            download_url=download_url,
            view_count=project.view_count,
            like_count=like_counts.get(project.id, 0),
            liked_by_me=project.id in liked_ids,
            comment_count=comment_counts.get(project.id, 0),
            top_comment=schemas.TopCommentResponse(
                id=top[0].id, user_id=top[0].user_id, display_name=top[1],
                body=top[0].body, like_count=top[2],
            ) if top else None,
        ))
    return result


@router.get("/dubs", response_model=List[schemas.PublicDubResponse])
def get_public_dubs(
    limit: int = Query(PUBLIC_DUBS_DEFAULT_LIMIT, ge=1, le=PUBLIC_DUBS_MAX_LIMIT),
    offset: int = Query(0, ge=0, le=10_000),
    sort: Literal["new", "top"] = "new",
    db: Session = Depends(get_db),
    current_user: models_db.User | None = Depends(get_optional_user),
):
    """Herkese açık dublajlar: en yeni ya da en çok beğenilen önce, sayfalı."""
    query = weekly_dub_service.visible_dubs(
        db, without_users=block_service.blocked_ids(db, current_user)
    )
    newest = (models_db.DubbingProject.created_at.desc(), models_db.DubbingProject.id)
    if sort == "top":
        likes = db.query(
            models_db.DubbingLike.project_id, func.count().label("likes")
        ).group_by(models_db.DubbingLike.project_id).subquery()
        query = query.outerjoin(
            likes, likes.c.project_id == models_db.DubbingProject.id
        ).order_by(func.coalesce(likes.c.likes, 0).desc(), *newest)
    else:
        query = query.order_by(*newest)
    return _dub_responses(db, query.offset(offset).limit(limit).all(), current_user)


@router.get("/weekly-dub", response_model=schemas.WeeklyDubResponse)
def get_weekly_dub(
    db: Session = Depends(get_db),
    current_user: models_db.User | None = Depends(get_optional_user),
):
    week = weekly_dub_service.current_week()
    selection = weekly_dub_service.get_selection(db, week)

    def playable(selected: models_db.WeeklyDub | None) -> list[schemas.PublicDubResponse]:
        if selected is None:
            return []
        return _dub_responses(
            db,
            weekly_dub_service.visible_dubs(db).filter(
                models_db.DubbingProject.id == selected.project_id
            ).all(),
            current_user,
        )

    dubs = playable(selection)
    if selection and not dubs and selection.source == "auto":
        replacement = weekly_dub_service.replace_unplayable(
            db,
            week,
            selection.project_id,
            lambda project_id: bool(_dub_responses(
                db,
                weekly_dub_service.visible_dubs(db).filter(models_db.DubbingProject.id == project_id).all(),
                None,
            )),
        )
        if replacement:
            selection, dubs = replacement, playable(replacement)
    # After the replacement: one person's block must not change everybody's pick.
    blocked = block_service.blocked_ids(db, current_user)
    hidden_by_block = any(dub.user_id in blocked for dub in dubs)
    if hidden_by_block:
        dubs = []
    return schemas.WeeklyDubResponse(
        week_start=week.start,
        week_end=week.end,
        source=selection.source if dubs else None,
        dub=dubs[0] if dubs else None,
        hidden_by_block=hidden_by_block,
    )


@router.get("/dubs/{project_id}", response_model=schemas.PublicDubResponse)
def get_public_dub(project_id: str, db: Session = Depends(get_db), current_user: models_db.User | None = Depends(get_optional_user)):
    rows = weekly_dub_service.visible_dubs(db).filter(models_db.DubbingProject.id == project_id).all()
    dubs = _dub_responses(db, rows, current_user)
    if not dubs:
        raise HTTPException(status_code=404, detail="Dublaj bulunamadı, gizli ya da silinmiş.")
    if dubs[0].user_id in block_service.blocked_ids(db, current_user):
        raise HTTPException(
            status_code=404,
            detail="Bu dublajı yapan kişiyi engelledin. Görmek için Hesabım sayfasından engeli kaldır.",
        )
    return dubs[0]


def _public_project(
    db: Session, project_id: str, detail: str = "Dublaj bulunamadı ya da gizli."
) -> models_db.DubbingProject:
    project = db.get(models_db.DubbingProject, project_id)
    if project is None or not weekly_dub_service.is_public(db, project):
        raise HTTPException(status_code=404, detail=detail)
    return project


def _reportable_dub(db: Session, project_id: str) -> models_db.DubbingProject:
    # A dub that is already hidden (or not finished) needs no report and no alert mail.
    return _public_project(db, project_id, "Dublaj bulunamadı. Sayfayı yenileyip tekrar dene.")


async def _store_report(
    *,
    db: Session,
    request: Request,
    background_tasks: BackgroundTasks,
    current_user: models_db.User | None,
    project: models_db.DubbingProject,
    payload: schemas.ContentReportCreate | schemas.AiResultReportCreate,
    comment: models_db.DubbingComment | None = None,
) -> dict[str, str]:
    """One report about a dub, a comment on it, the person who made either, or an AI voice."""
    if isinstance(payload, schemas.AiResultReportCreate):
        target_type = "ai_result"
    else:
        target_type = "user" if payload.target == "user" else "comment" if comment else "dub"
    author_id = comment.user_id if comment else project.user_id
    if target_type == "user" and not author_id:
        raise HTTPException(status_code=404, detail="Bu kullanıcı artık yok.")
    about_person = target_type in ("comment", "user")
    if about_person and current_user and author_id == current_user.id:
        raise HTTPException(status_code=400, detail="Kendini ya da kendi yorumunu bildiremezsin.")
    report = models_db.ContentReport(
        project_id=project.id,
        reporter_user_id=current_user.id if current_user else None,
        reason=payload.reason,
        details=payload.details,
        project_title=project.title,
        project_owner_name=report_service.owner_name(db, project),
        target_type=target_type,
        comment_id=comment.id if comment else None,
        comment_body=comment.body if comment else None,
    )
    if about_person:
        report.reported_user_id = author_id
        report.reported_user_name = db.query(models_db.User.display_name).filter(
            models_db.User.id == author_id
        ).scalar()

    if current_user:
        same_target = {
            "dub": models_db.ContentReport.project_id == project.id,
            "comment": models_db.ContentReport.comment_id == report.comment_id,
            "user": models_db.ContentReport.reported_user_id == author_id,
            "ai_result": models_db.ContentReport.project_id == project.id,
        }[target_type]
        duplicate = db.query(models_db.ContentReport).filter(
            same_target,
            models_db.ContentReport.target_type == target_type,
            models_db.ContentReport.reporter_user_id == current_user.id,
            models_db.ContentReport.reason == payload.reason,
            models_db.ContentReport.details == payload.details,
            models_db.ContentReport.status == "pending",
        ).first()
        if duplicate:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Gönderdiğin bildirim zaten inceleniyor.",
            )

    limit = await export_rate_limiter.consume(
        _viewer_key(request, current_user),
        10,
        namespace="report",
    )
    if not limit.allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Bugünlük bildirim sınırına ulaştın. Yarın tekrar deneyebilirsin.",
            headers={"Retry-After": str(limit.retry_after_seconds)},
        )

    title = project.title
    alert_key = {
        "dub": project.id,
        "comment": report.comment_id,
        "user": author_id,
        "ai_result": f"ai:{project.id}",
    }[target_type]
    db.add(report)
    db.commit()
    if await report_service.alert_allowed(alert_key):
        background_tasks.add_task(
            report_service.send_report_alert,
            title=title,
            reason=payload.reason,
            details=payload.details,
            target_type=target_type,
        )
    return {"message": "Rapor başarıyla alındı."}


@router.post("/ai-results/{output_video_id}/report", status_code=201)
async def report_ai_result(
    output_video_id: str,
    payload: schemas.AiResultReportCreate,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: models_db.User = Depends(get_current_user),
):
    """The maker of an AI dub reports what the AI voice produced; the dub is usually private."""
    project = db.query(models_db.DubbingProject).join(
        models_db.DubbingExport, models_db.DubbingExport.project_id == models_db.DubbingProject.id
    ).filter(
        models_db.DubbingExport.output_video_id == output_video_id,
        models_db.DubbingProject.user_id == current_user.id,
    ).first()
    if not project:
        raise HTTPException(status_code=404, detail="Bu dublaj artık yok.")
    return await _store_report(
        db=db, request=request, background_tasks=background_tasks, current_user=current_user,
        project=project, payload=payload,
    )


@router.post("/dubs/{project_id}/report", status_code=201)
async def report_public_dub(
    project_id: str,
    payload: schemas.ContentReportCreate,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: models_db.User | None = Depends(get_optional_user)
):
    return await _store_report(
        db=db, request=request, background_tasks=background_tasks, current_user=current_user,
        project=_reportable_dub(db, project_id), payload=payload,
    )


@router.post("/dubs/{project_id}/comments/{comment_id}/report", status_code=201)
async def report_comment(
    project_id: str,
    comment_id: str,
    payload: schemas.ContentReportCreate,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: models_db.User | None = Depends(get_optional_user),
):
    project = _reportable_dub(db, project_id)
    comment = db.query(models_db.DubbingComment).filter(
        models_db.DubbingComment.id == comment_id,
        models_db.DubbingComment.project_id == project_id,
        models_db.DubbingComment.status == "visible",
    ).first()
    if not comment:
        raise HTTPException(status_code=404, detail="Bu yorum artık yok.")
    return await _store_report(
        db=db, request=request, background_tasks=background_tasks, current_user=current_user,
        project=project, payload=payload, comment=comment,
    )

@router.post("/dubs/{project_id}/like")
def like_public_dub(
    project_id: str,
    db: Session = Depends(get_db),
    current_user: models_db.User = Depends(get_current_user)
):
    project = _public_project(db, project_id)
        
    existing_like = db.query(models_db.DubbingLike).filter(
        models_db.DubbingLike.project_id == project_id,
        models_db.DubbingLike.user_id == current_user.id
    ).first()
    
    if not existing_like:
        new_like = models_db.DubbingLike(project_id=project_id, user_id=current_user.id)
        db.add(new_like)
        try:
            db.commit()
        except IntegrityError:
            # Çift tıklamada iki istek yarışırsa ikincisi zaten beğenilmiş demektir.
            db.rollback()
        
    return {"message": "Beğenildi."}

@router.delete("/dubs/{project_id}/like")
def unlike_public_dub(
    project_id: str,
    db: Session = Depends(get_db),
    current_user: models_db.User = Depends(get_current_user)
):
    existing_like = db.query(models_db.DubbingLike).filter(
        models_db.DubbingLike.project_id == project_id,
        models_db.DubbingLike.user_id == current_user.id
    ).first()
    
    if existing_like:
        db.delete(existing_like)
        db.commit()
        
    return {"message": "Beğeni kaldırıldı."}

@router.post("/dubs/{project_id}/view")
async def view_public_dub(
    project_id: str,
    request: Request,
    db: Session = Depends(get_db),
    current_user: models_db.User | None = Depends(get_optional_user),
):
    project = _public_project(db, project_id)
        
    # Aynı izleyici (hesap ya da IP) bir dublajı günde bir kez sayar; döngüyle şişirilemez.
    first_view_today = await export_rate_limiter.consume(
        f"{project_id}:{_viewer_key(request, current_user)}",
        1,
        namespace="dubview",
    )
    if not first_view_today.allowed:
        return {"message": "Görüntüleme kaydedildi."}
    # One UPDATE in the database, so two viewers at the same moment both count.
    db.query(models_db.DubbingProject).filter(models_db.DubbingProject.id == project.id).update(
        {models_db.DubbingProject.view_count: models_db.DubbingProject.view_count + 1},
        synchronize_session=False,
    )
    db.commit()
    
    return {"message": "Görüntüleme kaydedildi."}

@router.get("/dubs/{project_id}/comments", response_model=List[schemas.CommentResponse])
def get_public_dub_comments(
    project_id: str,
    db: Session = Depends(get_db),
    current_user: models_db.User | None = Depends(get_optional_user)
):
    project = _public_project(db, project_id)
        
    comments = db.query(models_db.DubbingComment, models_db.User).join(
        models_db.User, models_db.DubbingComment.user_id == models_db.User.id
    ).filter(
        models_db.DubbingComment.project_id == project_id,
        models_db.DubbingComment.status == "visible",
        models_db.User.is_active.is_(True),
        models_db.User.id.notin_(block_service.blocked_ids(db, current_user)),
    ).order_by(models_db.DubbingComment.created_at.asc()).all()
    
    comment_ids = [comment.id for comment, _ in comments]
    like_counts = dict(
        db.query(models_db.CommentLike.comment_id, func.count())
        .filter(models_db.CommentLike.comment_id.in_(comment_ids))
        .group_by(models_db.CommentLike.comment_id)
        .all()
    ) if comment_ids else {}
    liked_ids = {
        comment_id for (comment_id,) in db.query(models_db.CommentLike.comment_id).filter(
            models_db.CommentLike.comment_id.in_(comment_ids),
            models_db.CommentLike.user_id == current_user.id,
        )
    } if current_user and comment_ids else set()

    result = []
    for comment, user in comments:
        result.append(schemas.CommentResponse(
            id=comment.id,
            project_id=comment.project_id,
            user_id=comment.user_id,
            display_name=user.display_name,
            body=comment.body,
            created_at=comment.created_at,
            is_mine=current_user is not None and comment.user_id == current_user.id,
            like_count=like_counts.get(comment.id, 0),
            liked_by_me=comment.id in liked_ids,
        ))
    return result

@router.post("/dubs/{project_id}/comments", response_model=schemas.CommentResponse, status_code=201)
async def add_public_dub_comment(
    project_id: str,
    payload: schemas.CommentCreate,
    db: Session = Depends(get_db),
    current_user: models_db.User = Depends(get_current_user)
):
    project = _public_project(db, project_id)
        
    if block_service.has_blocked(db, project.user_id, current_user.id):
        raise HTTPException(status_code=403, detail="Bu dublaja yorum yazamazsın.")

    body = payload.body.strip()
    if len(body) < 1 or len(body) > 500:
        raise HTTPException(status_code=400, detail="Yorum 1 ile 500 karakter arasında olmalıdır.")

    # Kısa aralıkta seri yorum ve günlük toplam sınırlanır; spam moderasyonu boğmasın.
    burst_key = f"comment:{current_user.id}"
    comment_burst_limiter.enforce(burst_key)
    daily = await export_rate_limiter.consume(
        str(current_user.id), DAILY_COMMENT_LIMIT, namespace="comment"
    )
    if not daily.allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Bugünlük yorum sınırına ulaştın. Yarın tekrar yorum yapabilirsin.",
            headers={"Retry-After": str(daily.retry_after_seconds)},
        )
    comment_burst_limiter.record_failure(burst_key)
        
    comment = models_db.DubbingComment(
        project_id=project_id,
        user_id=current_user.id,
        body=body
    )
    db.add(comment)
    db.commit()
    db.refresh(comment)
    
    return schemas.CommentResponse(
        id=comment.id,
        project_id=comment.project_id,
        user_id=comment.user_id,
        display_name=current_user.display_name,
        body=comment.body,
        created_at=comment.created_at,
        is_mine=True
    )

@router.post("/dubs/{project_id}/comments/{comment_id}/like")
def like_comment(
    project_id: str,
    comment_id: str,
    db: Session = Depends(get_db),
    current_user: models_db.User = Depends(get_current_user),
):
    comment = db.query(models_db.DubbingComment.id).join(
        models_db.DubbingProject, models_db.DubbingProject.id == models_db.DubbingComment.project_id
    ).filter(
        models_db.DubbingComment.id == comment_id,
        models_db.DubbingComment.project_id == project_id,
        models_db.DubbingComment.status == "visible",
        models_db.DubbingProject.visibility == "public",
        models_db.DubbingProject.moderation_status == "visible",
    ).first()
    if not comment:
        raise HTTPException(status_code=404, detail="Yorum bulunamadı.")
    if db.get(models_db.CommentLike, (comment_id, current_user.id)) is None:
        db.add(models_db.CommentLike(comment_id=comment_id, user_id=current_user.id))
        try:
            db.commit()
        except IntegrityError:
            # Çift tıklamada yarışan ikinci istek: yorum zaten beğenilmiştir.
            db.rollback()
    return {"message": "Yorum beğenildi."}


@router.delete("/dubs/{project_id}/comments/{comment_id}/like")
def unlike_comment(
    project_id: str,
    comment_id: str,
    db: Session = Depends(get_db),
    current_user: models_db.User = Depends(get_current_user),
):
    db.query(models_db.CommentLike).filter(
        models_db.CommentLike.comment_id == comment_id,
        models_db.CommentLike.user_id == current_user.id,
    ).delete(synchronize_session=False)
    db.commit()
    return {"message": "Beğeni kaldırıldı."}


@router.delete("/dubs/{project_id}/comments/{comment_id}")
def delete_public_dub_comment(
    project_id: str,
    comment_id: str,
    db: Session = Depends(get_db),
    current_user: models_db.User = Depends(get_current_user)
):
    from datetime import datetime, timezone
    
    comment = db.query(models_db.DubbingComment).filter(
        models_db.DubbingComment.id == comment_id,
        models_db.DubbingComment.project_id == project_id
    ).first()
    
    if not comment:
        raise HTTPException(status_code=404, detail="Yorum bulunamadı.")
        
    if comment.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Yalnızca kendi yorumunu silebilirsin.")
        
    comment.status = "hidden"
    comment.hidden_at = datetime.now(timezone.utc)
    comment.hidden_by = current_user.id
    db.commit()
    
    return {"message": "Yorum silindi."}
