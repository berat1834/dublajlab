from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from backend.config import allowed_origins, app_environment, ensure_media_directories, public_demo_policy
from backend.middleware.security_headers import SecurityHeadersMiddleware
from backend.models import DemoPolicyResponse, HealthResponse
from backend.routers.jobs import router as jobs_router, run_job_sweeper
from backend.routers.maintenance import router as maintenance_router
from backend.services.cleanup_service import run_periodic_cleanup
from backend.routers.templates import router as templates_router
from backend.routers.video import ffmpeg_service, router as video_router
from backend.routers.membership import router as membership_router
from backend.routers.payments import router as payments_router
from backend.routers.resend_webhook import router as resend_webhook_router
from backend.routers.analytics_router import router as analytics_router


logger = logging.getLogger("dublajlab")


@asynccontextmanager
async def lifespan(application: FastAPI) -> AsyncIterator[None]:
    ensure_media_directories()
    # Runs now and every minute: also closes dubs of the previous process once it
    # has stopped (during a deploy it is still running and finishes them itself).
    job_sweeper = asyncio.create_task(run_job_sweeper())
    demo_policy = public_demo_policy()
    application.state.demo_policy = demo_policy
    if demo_policy.enabled:
        logger.warning(
            "Public demo modu etkin: IP başına günlük %s export, medya TTL %s saat.",
            demo_policy.max_exports_per_ip_per_day,
            demo_policy.media_ttl_hours,
        )
    ffmpeg_status = await asyncio.to_thread(ffmpeg_service.check_availability)
    application.state.ffmpeg_status = ffmpeg_status.as_dict()
    if ffmpeg_status.available:
        logger.info("Medya araçları hazır: %s", ffmpeg_status.version)
    else:
        logger.warning("Medya işlemleri devre dışı: %s", ffmpeg_status.message)
    # Yalnızca canlıda: geliştirme ve test ortamındaki dosyalara dokunulmaz.
    cleanup_task = (
        asyncio.create_task(run_periodic_cleanup())
        if app_environment() == "production"
        else None
    )
    try:
        yield
    finally:
        job_sweeper.cancel()
        tasks = [job_sweeper] + ([cleanup_task] if cleanup_task else [])
        if cleanup_task:
            cleanup_task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


# Canlıda API dokümantasyonu kapalıdır; tüm uç noktaların (admin dahil) listesi herkese açık olmaz.
_docs_enabled = app_environment() != "production"
app = FastAPI(
    title="DublajLab API",
    version="0.2.0",
    description="Kendi sesinle Türkçe dublaj videosu üretme API'si.",
    lifespan=lifespan,
    docs_url="/docs" if _docs_enabled else None,
    redoc_url="/redoc" if _docs_enabled else None,
    openapi_url="/openapi.json" if _docs_enabled else None,
    # Eski mobil sürümler JSON gövdesini tür başlığı olmadan gönderebilir; eskisi gibi kabul edilir.
    strict_content_type=False,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)
app.add_middleware(SecurityHeadersMiddleware)
app.include_router(video_router)
app.include_router(templates_router)
app.include_router(jobs_router)
app.include_router(maintenance_router)
app.include_router(membership_router)
app.include_router(payments_router, prefix="/api/payments", tags=["payments"])
app.include_router(resend_webhook_router)
app.include_router(analytics_router)

from backend.routers.auth_router import router as auth_router
app.include_router(auth_router, prefix="/api/auth", tags=["auth"])

from backend.routers.oauth_router import router as oauth_router
app.include_router(oauth_router, prefix="/api/auth", tags=["oauth"])

from backend.routers.user_router import router as user_router
app.include_router(user_router, prefix="/api/me", tags=["me"])

from backend.routers.public_router import router as public_router
app.include_router(public_router)

from backend.routers.admin_router import router as admin_router
app.include_router(admin_router)

import backend.models_db as models_db
from backend.database import engine
models_db.Base.metadata.create_all(bind=engine)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(
    _: Request,
    exc: RequestValidationError,
) -> JSONResponse:
    errors = []
    for error in exc.errors():
        field = ".".join(str(part) for part in error.get("loc", []) if part != "body")
        error_type = error.get("type", "")
        if field == "text" and error_type == "string_too_long":
            message = "Dublaj metni en fazla 500 karakter olabilir."
        elif field == "text":
            message = "Dublaj metni boş bırakılamaz."
        elif field == "voice_style":
            message = "Geçersiz ses stili seçildi."
        elif field == "file":
            message = "Bir video dosyası seç."
        else:
            message = "Bu alan geçersiz veya eksik."
        errors.append({"field": field or "istek", "message": message})
    return JSONResponse(
        status_code=422,
        content={"detail": "Bilgileri kontrol edip tekrar dene.", "errors": errors},
    )


_health_redis = None


async def _redis_connected(redis_url: str) -> bool:
    """Tek bir Redis istemcisini yeniden kullanır; her sağlık kontrolünde yeni bağlantı açmaz."""
    global _health_redis
    import redis.asyncio as redis

    try:
        if _health_redis is None:
            _health_redis = redis.from_url(redis_url, socket_connect_timeout=2, socket_timeout=2)
        await _health_redis.ping()
        return True
    except Exception:
        return False


# HEAD de desteklenir; bazı uptime izleyicileri yalnızca HEAD isteği gönderir.
@app.api_route("/api/health", methods=["GET", "HEAD"], response_model=HealthResponse, tags=["health"])
async def health() -> HealthResponse:
    from backend.config import get_redis_url

    redis_url = get_redis_url()
    return HealthResponse(
        status="ok",
        app="DublajLab",
        version="0.2.0",
        redis_configured=bool(redis_url),
        redis_connected=await _redis_connected(redis_url) if redis_url else False,
    )


# Temporary, for moving the API behind Cloudflare: shows the caller only their own
# address as each proxy reported it, so the client-IP rule can be set from real
# data. Remove once Cloudflare is in place.
@app.get("/api/system/client-ip", tags=["system"])
async def client_ip_report(request: Request) -> dict[str, object]:
    from backend.services.rate_limit_service import resolve_client_ip

    forwarded = [hop.strip() for hop in request.headers.get("x-forwarded-for", "").split(",") if hop.strip()]
    return {
        "x_forwarded_for": forwarded,
        "x_real_ip": request.headers.get("x-real-ip"),
        "cf_connecting_ip": request.headers.get("cf-connecting-ip"),
        "peer": request.client.host if request.client else None,
        "resolved": resolve_client_ip(request, public_demo_policy().trust_proxy_headers),
        "trust_proxy_headers": public_demo_policy().trust_proxy_headers,
    }


@app.get("/api/system/ffmpeg", tags=["system"])
async def ffmpeg_status() -> dict[str, str | bool | None]:
    # Sunucudaki dosya yolu ve sürüm bilgisi dışarıya verilmez.
    status_result = await asyncio.to_thread(ffmpeg_service.check_availability)
    return {"available": status_result.available, "message": status_result.message}


@app.get(
    "/api/system/demo-policy",
    response_model=DemoPolicyResponse,
    tags=["system"],
)
async def demo_policy() -> DemoPolicyResponse:
    from backend.config import beta_daily_ai_limit, is_beta_access, lip_sync_availability

    policy = public_demo_policy()
    lip_sync_enabled, _ = lip_sync_availability()
    return DemoPolicyResponse(
        enabled=policy.enabled,
        max_file_size_mb=policy.max_file_size_mb,
        max_video_duration_seconds=policy.max_video_duration_seconds,
        max_recording_size_mb=policy.max_recording_size_mb,
        max_exports_per_ip_per_day=policy.max_exports_per_ip_per_day,
        media_ttl_hours=policy.media_ttl_hours,
        lipsync_enabled=lip_sync_enabled,
        beta_access=is_beta_access(),
        beta_daily_ai_limit=beta_daily_ai_limit(),
    )
