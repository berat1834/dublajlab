import asyncio
import os
from fastapi import APIRouter, Depends, HTTPException, Query
from jose import JWTError, jwt
from sqlalchemy.orm import Session
from sqlalchemy import case, func, or_
from typing import List, Dict, Any, Literal
from datetime import datetime, timedelta, timezone

from backend.database import get_db
from backend import config
import backend.models_db as models_db
import backend.schemas as schemas
from backend.routers.auth_router import get_current_user
from backend.routers.auth_router import oauth2_scheme
import backend.auth as auth
from backend.services.membership_service import has_active_vip
from backend.config import get_redis_url, MEDIA_ROOT, is_shopier_enabled, lip_sync_availability, STORAGE_PROVIDER
from backend.routers.video import ffmpeg_service
from backend.services.storage_provider import get_storage_provider
from backend.services import weekly_dub_service

router = APIRouter(prefix="/api/admin", tags=["admin"])


def get_admin_user(
    current_user: models_db.User = Depends(get_current_user),
    token: str | None = Depends(oauth2_scheme),
):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Yalnızca yöneticiler erişebilir.")
    if not current_user.mfa_enabled:
        raise HTTPException(status_code=403, detail="Önce yönetici hesabın için iki adımlı doğrulamayı kur.")
    # Signed in by cookie only: the short-lived admin token is missing or expired.
    if not token:
        raise HTTPException(status_code=403, detail="Yönetici sayfaları için doğrulama kodunu gir.")
    try:
        claims = jwt.decode(token, auth.SECRET_KEY, algorithms=[auth.ALGORITHM])
    except JWTError as exc:
        raise HTTPException(status_code=401, detail="Oturum geçersiz.") from exc
    if claims.get("amr") != "totp":
        raise HTTPException(status_code=403, detail="Yönetici sayfaları için doğrulama kodunu gir.")
    return current_user


def _user_response(user: models_db.User) -> schemas.UserResponse:
    response = schemas.UserResponse.model_validate(user)
    return response.model_copy(update={
        "has_active_vip": has_active_vip(user),
        "has_password": bool(user.password_hash),
    })


def _record_audit(
    db: Session,
    admin: models_db.User,
    action: str,
    target_type: str,
    target_id: str,
    details: str | None = None,
) -> None:
    db.add(models_db.AdminAuditLog(
        admin_user_id=admin.id,
        action=action,
        target_type=target_type,
        target_id=target_id,
        details=details,
    ))


def _hide_comment(db: Session, admin: models_db.User, comment: models_db.DubbingComment) -> None:
    comment.status = "hidden"
    comment.hidden_at = datetime.now(timezone.utc)
    comment.hidden_by = admin.id
    _record_audit(db, admin, "comment_hidden", "comment", comment.id)


def _set_user_active(
    db: Session, admin: models_db.User, user: models_db.User, active: bool
) -> None:
    """A disabled account cannot sign in, and its dubs and comments are not shown."""
    if user.role == "admin":
        raise HTTPException(status_code=400, detail="Yönetici hesabı buradan kapatılamaz.")
    user.is_active = active
    _record_audit(
        db, admin, "user_enabled" if active else "user_disabled", "user", user.id
    )


@router.patch("/users/{user_id}/active", response_model=schemas.UserResponse)
def update_user_active(
    user_id: str,
    active: bool,
    db: Session = Depends(get_db),
    admin: models_db.User = Depends(get_admin_user),
):
    user = db.query(models_db.User).filter(models_db.User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı.")
    _set_user_active(db, admin, user, active)
    if active:
        # An account that is open again must not keep reports that say it was closed.
        db.query(models_db.ContentReport).filter(
            models_db.ContentReport.reported_user_id == user.id,
            models_db.ContentReport.target_type == "user",
            models_db.ContentReport.status == "action_taken",
        ).update(
            {"status": "reviewed", "reviewed_at": datetime.now(timezone.utc), "reviewed_by": admin.id},
            synchronize_session=False,
        )
    db.commit()
    db.refresh(user)
    return _user_response(user)


@router.get("/users", response_model=List[schemas.UserResponse])
def list_users(
    q: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=25, ge=1, le=100),
    db: Session = Depends(get_db),
    admin: models_db.User = Depends(get_admin_user),
):
    query = db.query(models_db.User)
    if q and q.strip():
        # "_" and "%" in an address are letters here, not wildcards.
        escaped = q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        query = query.filter(or_(
            models_db.User.email.ilike(pattern, escape="\\"),
            models_db.User.display_name.ilike(pattern, escape="\\"),
        ))
    users = query.order_by(models_db.User.created_at.desc()).limit(limit).all()
    return [_user_response(user) for user in users]


@router.patch("/users/{user_id}/membership", response_model=schemas.UserResponse)
def update_user_membership(
    user_id: str,
    payload: schemas.MembershipAdminUpdate,
    db: Session = Depends(get_db),
    admin: models_db.User = Depends(get_admin_user),
):
    user = db.query(models_db.User).filter(models_db.User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı.")
    if user.role == "admin":
        raise HTTPException(status_code=400, detail="Yönetici hesapları her zaman VIP erişimine sahiptir.")

    user.membership_tier = payload.tier
    user.membership_expires_at = (
        datetime.now(timezone.utc) + timedelta(days=payload.duration_days)
        if payload.tier == "vip"
        else None
    )
    _record_audit(
        db, admin, "membership_updated", "user", user.id,
        f"tier={payload.tier};duration_days={payload.duration_days}",
    )
    db.commit()
    db.refresh(user)
    return _user_response(user)

@router.get("/reports", response_model=List[schemas.ContentReportResponse])
def get_reports(db: Session = Depends(get_db), admin: models_db.User = Depends(get_admin_user)):
    reports = db.query(models_db.ContentReport).order_by(
        case((models_db.ContentReport.status == "pending", 0), else_=1),
        models_db.ContentReport.created_at.desc()
    ).all()
    project_ids = {report.project_id for report in reports}
    live = {
        row.id: row
        for row in db.query(
            models_db.DubbingProject.id,
            models_db.DubbingProject.title,
            models_db.DubbingProject.moderation_status,
            models_db.User.display_name,
        ).outerjoin(
            models_db.User, models_db.User.id == models_db.DubbingProject.user_id
        ).filter(models_db.DubbingProject.id.in_(project_ids))
    } if project_ids else {}
    comment_ids = {report.comment_id for report in reports if report.comment_id}
    visible_comments = {
        comment_id for (comment_id,) in db.query(models_db.DubbingComment.id).filter(
            models_db.DubbingComment.id.in_(comment_ids),
            models_db.DubbingComment.status == "visible",
        )
    } if comment_ids else set()
    user_ids = {report.reported_user_id for report in reports if report.reported_user_id}
    disabled_users = {
        user_id for (user_id,) in db.query(models_db.User.id).filter(
            models_db.User.id.in_(user_ids), models_db.User.is_active.isnot(True)
        )
    } if user_ids else set()
    items = []
    for report in reports:
        item = schemas.ContentReportResponse.model_validate(report)
        item.comment_hidden = bool(report.comment_id) and report.comment_id not in visible_comments
        item.user_disabled = report.reported_user_id in disabled_users
        row = live.get(report.project_id)
        if row:
            item.project_hidden = row.moderation_status == "hidden"
            # Reports made before the snapshot columns existed have no title and owner.
            if report.project_title is None:
                item.project_title, item.project_owner_name = row.title, row.display_name
        items.append(item)
    return items

@router.patch("/reports/{report_id}")
def update_report_status(
    report_id: str,
    status: Literal["reviewed", "dismissed", "action_taken"],
    db: Session = Depends(get_db),
    admin: models_db.User = Depends(get_admin_user)
):
    report = db.query(models_db.ContentReport).filter(models_db.ContentReport.id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı.")
    if status == "action_taken" and report.target_type == "ai_result":
        # The maker reported their own result; hiding their dub would punish them for it.
        raise HTTPException(status_code=400, detail="Bu bildirim yalnızca incelendi olarak işaretlenebilir.")

    report.status = status
    report.reviewed_at = datetime.now(timezone.utc)
    report.reviewed_by = admin.id
    _record_audit(db, admin, "report_status_updated", "report", report.id, f"status={status}")
    if status == "action_taken" and report.target_type == "comment":
        comment = db.query(models_db.DubbingComment).filter(
            models_db.DubbingComment.id == report.comment_id
        ).first()
        if comment:
            _hide_comment(db, admin, comment)
    elif status == "action_taken" and report.target_type == "user":
        user = db.query(models_db.User).filter(
            models_db.User.id == report.reported_user_id
        ).first()
        if user:
            _set_user_active(db, admin, user, False)
    elif status == "action_taken":
        project = db.query(models_db.DubbingProject).filter(
            models_db.DubbingProject.id == report.project_id
        ).first()
        if project:
            project.moderation_status = "hidden"
            _record_audit(
                db,
                admin,
                "project_moderation_updated",
                "project",
                project.id,
                f"moderation_status=hidden; report_id={report.id}",
            )
    db.commit()
    db.refresh(report)
    return report

@router.patch("/projects/{project_id}/moderation")
def update_project_moderation(
    project_id: str,
    moderation_status: Literal["visible", "hidden"],
    db: Session = Depends(get_db),
    admin: models_db.User = Depends(get_admin_user)
):
    project = db.query(models_db.DubbingProject).filter(models_db.DubbingProject.id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Proje bulunamadı.")

    project.moderation_status = moderation_status
    if moderation_status == "visible":
        # A restored dub must not keep reports that say it was taken down.
        db.query(models_db.ContentReport).filter(
            models_db.ContentReport.project_id == project.id,
            models_db.ContentReport.target_type == "dub",
            models_db.ContentReport.status == "action_taken",
        ).update(
            {"status": "reviewed", "reviewed_at": datetime.now(timezone.utc), "reviewed_by": admin.id},
            synchronize_session=False,
        )
    _record_audit(
        db, admin, "project_moderation_updated", "project", project.id,
        f"moderation_status={moderation_status}",
    )
    db.commit()
    db.refresh(project)
    return project

@router.post("/weekly-dub", status_code=204)
def select_weekly_dub(
    payload: schemas.WeeklyDubSelect,
    db: Session = Depends(get_db),
    admin: models_db.User = Depends(get_admin_user),
):
    week = weekly_dub_service.current_week()
    candidates = weekly_dub_service.visible_dubs(db, available_until=week.ends_at)
    if not candidates.filter(models_db.DubbingProject.id == payload.project_id).first():
        raise HTTPException(
            status_code=409,
            detail="Bu dublaj herkese açık değil ya da saklama süresi hafta bitmeden doluyor.",
        )
    from backend.routers.public_router import _dub_responses

    rows = weekly_dub_service.visible_dubs(db).filter(
        models_db.DubbingProject.id == payload.project_id
    ).all()
    if not _dub_responses(db, rows, None):
        raise HTTPException(status_code=409, detail="Bu dublajın video dosyası bulunamadı.")
    _record_audit(
        db, admin, "weekly_dub_selected", "project", payload.project_id, f"week={week.start}"
    )
    weekly_dub_service.store_selection(
        db, week, payload.project_id, source="admin", selected_by=admin.id
    )


@router.delete("/weekly-dub", status_code=204)
def reset_weekly_dub(
    db: Session = Depends(get_db),
    admin: models_db.User = Depends(get_admin_user),
):
    """Back to the automatic choice."""
    week = weekly_dub_service.current_week()
    db.query(models_db.WeeklyDub).filter(
        models_db.WeeklyDub.week_start == week.start
    ).delete(synchronize_session=False)
    _record_audit(db, admin, "weekly_dub_reset", "week", str(week.start))
    db.commit()


@router.patch("/comments/{comment_id}/hide")
def hide_comment(
    comment_id: str,
    db: Session = Depends(get_db),
    admin: models_db.User = Depends(get_admin_user)
):
    comment = db.query(models_db.DubbingComment).filter(models_db.DubbingComment.id == comment_id).first()
    if not comment:
        raise HTTPException(status_code=404, detail="Yorum bulunamadı.")

    _hide_comment(db, admin, comment)
    db.commit()
    return {"message": "Yorum gizlendi."}


@router.get("/comments", response_model=List[schemas.AdminCommentResponse])
def list_comments(
    comment_status: Literal["visible", "hidden", "all"] = "visible",
    db: Session = Depends(get_db),
    admin: models_db.User = Depends(get_admin_user),
):
    query = db.query(models_db.DubbingComment, models_db.User.display_name).outerjoin(
        models_db.User, models_db.User.id == models_db.DubbingComment.user_id
    )
    if comment_status != "all":
        query = query.filter(models_db.DubbingComment.status == comment_status)
    rows = query.order_by(models_db.DubbingComment.created_at.desc()).limit(100).all()
    return [
        schemas.AdminCommentResponse(
            id=comment.id,
            project_id=comment.project_id,
            user_id=comment.user_id,
            display_name=display_name or "Silinmiş kullanıcı",
            body=comment.body,
            status=comment.status,
            created_at=comment.created_at,
        )
        for comment, display_name in rows
    ]


@router.get("/audit-logs", response_model=List[schemas.AdminAuditLogResponse])
def list_audit_logs(
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
    admin: models_db.User = Depends(get_admin_user),
):
    return db.query(models_db.AdminAuditLog).order_by(
        models_db.AdminAuditLog.created_at.desc()
    ).limit(limit).all()

@router.get("/ops/metrics")
async def get_ops_metrics(
    db: Session = Depends(get_db),
    admin: models_db.User = Depends(get_admin_user)
) -> Dict[str, Any]:
    # 1. Health & Config
    redis_url = get_redis_url()
    redis_configured = bool(redis_url)
    redis_connected = False
    redis_error = None
    if redis_configured:
        try:
            import redis.asyncio as aioredis
            client = aioredis.from_url(redis_url)
            try:
                await client.ping()
                redis_connected = True
            finally:
                await client.aclose()
        except Exception as exc:
            redis_error = type(exc).__name__

    media_root_exists = MEDIA_ROOT.exists()
    media_root_writable = os.access(MEDIA_ROOT, os.W_OK) if media_root_exists else False

    storage = get_storage_provider()
    storage_provider_name = STORAGE_PROVIDER
    storage_configured = storage.is_configured()
    storage_accessible = await asyncio.to_thread(storage.healthcheck)

    ffmpeg_status = await asyncio.to_thread(ffmpeg_service.check_availability)
    lip_sync_enabled, lip_sync_provider = lip_sync_availability()

    database_connected = True
    try:
        from sqlalchemy import text
        db.execute(text("SELECT 1"))
    except Exception:
        database_connected = False

    # 2. Database Metrics
    now = datetime.now(timezone.utc)
    total_users = db.query(func.count(models_db.User.id)).scalar() or 0
    active_vip_users = db.query(func.count(models_db.User.id)).filter(
        models_db.User.membership_tier == "vip",
        models_db.User.membership_expires_at > now
    ).scalar() or 0

    total_projects = db.query(func.count(models_db.DubbingProject.id)).scalar() or 0
    completed_exports = db.query(func.count(models_db.DubbingProject.id)).filter(models_db.DubbingProject.status == "completed").scalar() or 0
    failed_exports = db.query(func.count(models_db.DubbingProject.id)).filter(models_db.DubbingProject.status == "failed").scalar() or 0
    public_dubs_count = db.query(func.count(models_db.DubbingProject.id)).filter(models_db.DubbingProject.visibility == "public").scalar() or 0

    pending_payments = db.query(func.count(models_db.Payment.id)).filter(models_db.Payment.status == "pending").scalar() or 0
    paid_payments = db.query(func.count(models_db.Payment.id)).filter(models_db.Payment.status == "paid").scalar() or 0
    failed_payments = db.query(func.count(models_db.Payment.id)).filter(models_db.Payment.status == "failed").scalar() or 0

    comments_count = db.query(func.count(models_db.DubbingComment.id)).scalar() or 0
    reports_count = db.query(func.count(models_db.ContentReport.id)).scalar() or 0

    email_window_start = now - timedelta(hours=24)
    email_event_counts = dict(
        db.query(
            models_db.EmailDeliveryEvent.event_type,
            func.count(models_db.EmailDeliveryEvent.id),
        ).filter(
            models_db.EmailDeliveryEvent.occurred_at >= email_window_start
        ).group_by(models_db.EmailDeliveryEvent.event_type).all()
    )
    email_last_event_at = db.query(
        func.max(models_db.EmailDeliveryEvent.occurred_at)
    ).scalar()

    product_metrics_since = now.date() - timedelta(days=29)
    product_metrics = db.query(
        models_db.ProductMetricDaily.event_date,
        models_db.ProductMetricDaily.event_name,
        models_db.ProductMetricDaily.event_count,
    ).filter(
        models_db.ProductMetricDaily.event_date >= product_metrics_since,
    ).order_by(
        models_db.ProductMetricDaily.event_date.desc(),
        models_db.ProductMetricDaily.event_name,
    ).all() if config.is_product_metrics_enabled() else []

    # 3. Recent failed jobs (projects with status=failed)
    recent_failed = db.query(models_db.DubbingProject).filter(models_db.DubbingProject.status == "failed").order_by(models_db.DubbingProject.created_at.desc()).limit(10).all()
    recent_failed_list = [
        {
            "id": p.id,
            "title": p.title,
            "created_at": p.created_at.isoformat() if p.created_at else None,
            "status": p.status
        }
        for p in recent_failed
    ]

    return {
        "app_status": "ok",
        "database_connected": database_connected,
        "redis_configured": redis_configured,
        "redis_connected": redis_connected,
        "redis_error": redis_error,
        "media_root_exists": media_root_exists,
        "media_root_writable": media_root_writable,
        "storage_provider": storage_provider_name,
        "storage_configured": storage_configured,
        "storage_accessible": storage_accessible,
        "ffmpeg_available": ffmpeg_status.available,
        "ffprobe_available": bool(ffmpeg_status.ffprobe_path),
        "lipsync_enabled": lip_sync_enabled,
        "lipsync_provider": lip_sync_provider,
        "shopier_enabled": is_shopier_enabled(),
        "shopier_checkout_available": config.is_checkout_available(),
        "product_metrics_enabled": config.is_product_metrics_enabled(),
        "resend_webhook_configured": bool(os.getenv("RESEND_WEBHOOK_SECRET", "").strip()),

        "total_users": total_users,
        "active_vip_users": active_vip_users,
        "total_projects": total_projects,
        "completed_exports": completed_exports,
        "failed_exports": failed_exports,
        "public_dubs_count": public_dubs_count,
        "pending_payments": pending_payments,
        "paid_payments": paid_payments,
        "failed_payments": failed_payments,
        "comments_count": comments_count,
        "reports_count": reports_count,
        "email_events_24h": sum(email_event_counts.values()),
        "email_delivered_24h": email_event_counts.get("email.delivered", 0),
        "email_delayed_24h": email_event_counts.get("email.delivery_delayed", 0),
        "email_bounced_24h": email_event_counts.get("email.bounced", 0),
        "email_complained_24h": email_event_counts.get("email.complained", 0),
        "email_failed_24h": email_event_counts.get("email.failed", 0),
        "email_last_event_at": email_last_event_at.isoformat() if email_last_event_at else None,
        "product_metrics_30d": [
            {
                "date": event_date.isoformat(),
                "event": event_name,
                "count": event_count,
            }
            for event_date, event_name, event_count in product_metrics
        ],

        "recent_failed_jobs": recent_failed_list
    }
