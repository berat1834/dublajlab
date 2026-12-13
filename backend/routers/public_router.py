from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, status
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from typing import List

from backend.database import get_db
import backend.models_db as models_db
import backend.schemas as schemas
from backend.services import report_service
from backend.services.file_storage import FileStorageService
from backend.routers.auth_router import get_current_user, get_current_user_optional
from backend.services.storage_provider import get_storage_provider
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

@router.get("/dubs", response_model=List[schemas.PublicDubResponse])
def get_public_dubs(
    limit: int = Query(PUBLIC_DUBS_DEFAULT_LIMIT, ge=1, le=PUBLIC_DUBS_MAX_LIMIT),
    offset: int = Query(0, ge=0, le=10_000),
    db: Session = Depends(get_db),
    current_user: models_db.User | None = Depends(get_optional_user),
):
    """En yeni herkese açık dublajlar; sayfalı ve sayfa başına sabit sayıda sorguyla."""
    projects = db.query(models_db.DubbingProject, models_db.User).join(
        models_db.User, models_db.DubbingProject.user_id == models_db.User.id
    ).filter(
        models_db.DubbingProject.visibility == "public",
        models_db.DubbingProject.status == "completed",
        models_db.DubbingProject.moderation_status == "visible"
    ).order_by(models_db.DubbingProject.created_at.desc()).offset(offset).limit(limit).all()
    if not projects:
        return []

    project_ids = [project.id for project, _ in projects]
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

    provider = get_storage_provider()
    result = []
    for project, user in projects:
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
        if not provider.file_exists(filename):
            continue
        download_url = provider.get_public_url(filename)
        if not download_url:
            continue
        result.append(schemas.PublicDubResponse(
            project_id=project.id,
            title=project.title,
            display_name=user.display_name,
            created_at=project.created_at,
            duration_seconds=project.duration_seconds,
            download_url=download_url,
            view_count=project.view_count,
            like_count=like_counts.get(project.id, 0),
            liked_by_me=project.id in liked_ids,
        ))
    return result

@router.get("/dubs/{project_id}", response_model=schemas.PublicDubResponse)
def get_public_dub(project_id: str, db: Session = Depends(get_db), current_user: models_db.User | None = Depends(get_optional_user)):
    record = db.query(models_db.DubbingProject, models_db.User).join(
        models_db.User, models_db.DubbingProject.user_id == models_db.User.id
    ).filter(
        models_db.DubbingProject.id == project_id,
        models_db.DubbingProject.visibility == "public",
        models_db.DubbingProject.status == "completed",
        models_db.DubbingProject.moderation_status == "visible"
    ).first()
    
    if not record:
        raise HTTPException(status_code=404, detail="Dublaj bulunamadı veya gizli.")
        
    project, user = record
    
    export = db.query(models_db.DubbingExport).filter(
        models_db.DubbingExport.project_id == project.id
    ).order_by(models_db.DubbingExport.created_at.desc()).first()
    
    if not export or not export.output_video_id:
        raise HTTPException(status_code=404, detail="Dublaj dosyası bulunamadı.")
    if retention_has_expired(export.retention_expires_at):
        raise HTTPException(status_code=404, detail="Dublaj dosyası silinmiş.")
        
    provider = get_storage_provider()
    filename = f"{export.output_video_id}.mp4"
    try:
        meta = storage.get_output_metadata(export.output_video_id)
        filename = str(meta.get("stored_filename") or filename)
    except HTTPException:
        if provider.provider_name != "s3":
            raise HTTPException(status_code=404, detail="Dublaj dosyası silinmiş.")
    if not provider.file_exists(filename):
        raise HTTPException(status_code=404, detail="Dublaj dosyası silinmiş.")
    download_url = provider.get_public_url(filename)
    if not download_url:
        raise HTTPException(status_code=404, detail="Dublaj dosyası silinmiş.")
        
    like_count = db.query(models_db.DubbingLike).filter(models_db.DubbingLike.project_id == project.id).count()
    liked_by_me = False
    if current_user:
        liked_by_me = db.query(models_db.DubbingLike).filter(
            models_db.DubbingLike.project_id == project.id,
            models_db.DubbingLike.user_id == current_user.id
        ).count() > 0
        
    return schemas.PublicDubResponse(
        project_id=project.id,
        title=project.title,
        display_name=user.display_name,
        created_at=project.created_at,
        duration_seconds=project.duration_seconds,
        download_url=download_url,
        view_count=project.view_count,
        like_count=like_count,
        liked_by_me=liked_by_me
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
    project = db.query(models_db.DubbingProject).filter(
        models_db.DubbingProject.id == project_id,
        models_db.DubbingProject.visibility == "public"
    ).first()
    
    if not project:
        raise HTTPException(status_code=404, detail="Proje bulunamadı.")

    if current_user:
        duplicate = db.query(models_db.ContentReport).filter(
            models_db.ContentReport.project_id == project_id,
            models_db.ContentReport.reporter_user_id == current_user.id,
            models_db.ContentReport.reason == payload.reason,
            models_db.ContentReport.details == payload.details,
            models_db.ContentReport.status == "pending",
        ).first()
        if duplicate:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Bu içerik için incelemede olan bir raporunuz var.",
            )

    reporter_key = (
        f"user:{current_user.id}"
        if current_user
        else f"ip:{resolve_client_ip(request, public_demo_policy().trust_proxy_headers)}"
    )
    limit = await export_rate_limiter.consume(
        reporter_key,
        10,
        namespace="report",
    )
    if not limit.allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Günlük rapor sınırına ulaştınız. Lütfen daha sonra tekrar deneyin.",
            headers={"Retry-After": str(limit.retry_after_seconds)},
        )

    report = models_db.ContentReport(
        project_id=project_id,
        reporter_user_id=current_user.id if current_user else None,
        reason=payload.reason,
        details=payload.details,
        project_title=project.title,
        project_owner_name=report_service.owner_name(db, project),
    )
    title = project.title
    db.add(report)
    db.commit()
    if await report_service.alert_allowed(project_id):
        background_tasks.add_task(
            report_service.send_report_alert,
            title=title,
            reason=payload.reason,
            details=payload.details,
        )
    return {"message": "Rapor başarıyla alındı."}

@router.post("/dubs/{project_id}/like")
def like_public_dub(
    project_id: str,
    db: Session = Depends(get_db),
    current_user: models_db.User = Depends(get_current_user)
):
    project = db.query(models_db.DubbingProject).filter(
        models_db.DubbingProject.id == project_id,
        models_db.DubbingProject.visibility == "public",
        models_db.DubbingProject.status == "completed",
        models_db.DubbingProject.moderation_status == "visible"
    ).first()
    
    if not project:
        raise HTTPException(status_code=404, detail="Proje bulunamadı veya gizli.")
        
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
    project = db.query(models_db.DubbingProject).filter(
        models_db.DubbingProject.id == project_id,
        models_db.DubbingProject.visibility == "public",
        models_db.DubbingProject.status == "completed",
        models_db.DubbingProject.moderation_status == "visible"
    ).first()
    
    if not project:
        raise HTTPException(status_code=404, detail="Proje bulunamadı veya gizli.")
        
    # Aynı izleyici (hesap ya da IP) bir dublajı günde bir kez sayar; döngüyle şişirilemez.
    first_view_today = await export_rate_limiter.consume(
        f"{project_id}:{_viewer_key(request, current_user)}",
        1,
        namespace="dubview",
    )
    if not first_view_today.allowed:
        return {"message": "Görüntüleme kaydedildi."}
    project.view_count += 1
    db.commit()
    
    return {"message": "Görüntüleme kaydedildi."}

@router.get("/dubs/{project_id}/comments", response_model=List[schemas.CommentResponse])
def get_public_dub_comments(
    project_id: str,
    db: Session = Depends(get_db),
    current_user: models_db.User | None = Depends(get_optional_user)
):
    project = db.query(models_db.DubbingProject).filter(
        models_db.DubbingProject.id == project_id,
        models_db.DubbingProject.visibility == "public",
        models_db.DubbingProject.status == "completed",
        models_db.DubbingProject.moderation_status == "visible"
    ).first()
    
    if not project:
        raise HTTPException(status_code=404, detail="Proje bulunamadı veya gizli.")
        
    comments = db.query(models_db.DubbingComment, models_db.User).join(
        models_db.User, models_db.DubbingComment.user_id == models_db.User.id
    ).filter(
        models_db.DubbingComment.project_id == project_id,
        models_db.DubbingComment.status == "visible"
    ).order_by(models_db.DubbingComment.created_at.asc()).all()
    
    result = []
    for comment, user in comments:
        result.append(schemas.CommentResponse(
            id=comment.id,
            project_id=comment.project_id,
            user_id=comment.user_id,
            display_name=user.display_name,
            body=comment.body,
            created_at=comment.created_at,
            is_mine=current_user is not None and comment.user_id == current_user.id
        ))
    return result

@router.post("/dubs/{project_id}/comments", response_model=schemas.CommentResponse, status_code=201)
async def add_public_dub_comment(
    project_id: str,
    payload: schemas.CommentCreate,
    db: Session = Depends(get_db),
    current_user: models_db.User = Depends(get_current_user)
):
    project = db.query(models_db.DubbingProject).filter(
        models_db.DubbingProject.id == project_id,
        models_db.DubbingProject.visibility == "public",
        models_db.DubbingProject.status == "completed",
        models_db.DubbingProject.moderation_status == "visible"
    ).first()
    
    if not project:
        raise HTTPException(status_code=404, detail="Proje bulunamadı veya gizli.")
        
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
        raise HTTPException(status_code=403, detail="Sadece kendi yorumunuzu silebilirsiniz.")
        
    comment.status = "hidden"
    comment.hidden_at = datetime.now(timezone.utc)
    comment.hidden_by = current_user.id
    db.commit()
    
    return {"message": "Yorum silindi."}
