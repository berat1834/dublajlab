from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv


BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")
load_dotenv(BASE_DIR.parent / ".env")

MEDIA_ROOT = Path(os.getenv("MEDIA_ROOT", BASE_DIR / "data")).resolve()
UPLOAD_DIR = MEDIA_ROOT / "uploads"
OUTPUT_DIR = MEDIA_ROOT / "outputs"
AUDIO_DIR = MEDIA_ROOT / "audio"
SUBTITLE_DIR = MEDIA_ROOT / "subtitles"
RECORDING_DIR = MEDIA_ROOT / "recordings"
TEMP_DIR = MEDIA_ROOT / "tmp"
METADATA_DIR = MEDIA_ROOT / "metadata"

STORAGE_PROVIDER = os.getenv("STORAGE_PROVIDER", "local").lower()
S3_ENDPOINT_URL = os.getenv("S3_ENDPOINT_URL", "")
S3_ACCESS_KEY_ID = os.getenv("S3_ACCESS_KEY_ID", "")
S3_SECRET_ACCESS_KEY = os.getenv("S3_SECRET_ACCESS_KEY", "")
S3_BUCKET_NAME = os.getenv("S3_BUCKET_NAME", "")
S3_PUBLIC_BASE_URL = os.getenv("S3_PUBLIC_BASE_URL", "")

FFMPEG_BINARY = os.getenv("FFMPEG_BINARY", "ffmpeg")
FFPROBE_BINARY = os.getenv("FFPROBE_BINARY", "ffprobe")
LIPSYNC_ENABLED = os.getenv("LIPSYNC_ENABLED", "false").lower() in ("true", "1", "yes", "on")
LIPSYNC_PROVIDERS = frozenset({"disabled", "local", "modal", "api"})
LIPSYNC_PROVIDER = os.getenv("LIPSYNC_PROVIDER", "disabled").strip().lower()
if LIPSYNC_PROVIDER not in LIPSYNC_PROVIDERS:
    raise ValueError(
        "LIPSYNC_PROVIDER disabled, local, modal veya api değerlerinden biri olmalıdır."
    )
LIPSYNC_WEBHOOK_URL = os.getenv("LIPSYNC_WEBHOOK_URL", "")
MAX_FILE_SIZE = 50 * 1024 * 1024
MAX_VIDEO_DURATION = 60.0
MAX_RECORDING_SIZE = 10 * 1024 * 1024
ALLOWED_EXTENSIONS = {".mp4", ".mov", ".webm"}
ALLOWED_RECORDING_EXTENSIONS = {".webm", ".wav", ".mp3", ".m4a", ".ogg", ".mp4"}
MEGABYTE = 1024 * 1024


@dataclass(frozen=True)
class PublicDemoPolicy:
    enabled: bool
    max_file_size_mb: int
    max_video_duration_seconds: float
    max_recording_size_mb: int
    max_exports_per_ip_per_day: int
    media_ttl_hours: int
    trust_proxy_headers: bool

    @property
    def max_file_size_bytes(self) -> int:
        return self.max_file_size_mb * MEGABYTE

    @property
    def max_recording_size_bytes(self) -> int:
        return self.max_recording_size_mb * MEGABYTE


def _boolean_setting(name: str, default: bool = False) -> bool:
    raw_value = os.getenv(name)
    if raw_value is None or not raw_value.strip():
        return default
    normalized = raw_value.strip().lower()
    if normalized in {"1", "true", "yes", "on"}:
        return True
    if normalized in {"0", "false", "no", "off"}:
        return False
    raise ValueError(f"{name} true veya false olmalıdır.")


def _positive_int_setting(name: str, default: int) -> int:
    try:
        value = int(os.getenv(name, str(default)))
    except ValueError as exc:
        raise ValueError(f"{name} pozitif bir tam sayı olmalıdır.") from exc
    if value < 1:
        raise ValueError(f"{name} en az 1 olmalıdır.")
    return value


def _positive_float_setting(name: str, default: float) -> float:
    try:
        value = float(os.getenv(name, str(default)))
    except ValueError as exc:
        raise ValueError(f"{name} pozitif bir sayı olmalıdır.") from exc
    if value <= 0:
        raise ValueError(f"{name} sıfırdan büyük olmalıdır.")
    return value


def public_demo_policy() -> PublicDemoPolicy:
    """Returns runtime demo limits, capped by the normal application limits."""

    return PublicDemoPolicy(
        enabled=_boolean_setting("PUBLIC_DEMO_MODE", False),
        max_file_size_mb=min(
            _positive_int_setting("DEMO_MAX_FILE_SIZE_MB", 20),
            MAX_FILE_SIZE // MEGABYTE,
        ),
        max_video_duration_seconds=min(
            _positive_float_setting("DEMO_MAX_VIDEO_DURATION_SECONDS", 30.0),
            MAX_VIDEO_DURATION,
        ),
        max_recording_size_mb=min(
            _positive_int_setting("DEMO_MAX_RECORDING_SIZE_MB", 5),
            MAX_RECORDING_SIZE // MEGABYTE,
        ),
        max_exports_per_ip_per_day=_positive_int_setting(
            "DEMO_MAX_EXPORTS_PER_IP_PER_DAY",
            5,
        ),
        media_ttl_hours=min(
            _positive_int_setting("DEMO_MEDIA_TTL_HOURS", 24),
            8760,
        ),
        trust_proxy_headers=_boolean_setting("TRUST_PROXY_HEADERS", False),
    )


def max_concurrent_exports() -> int:
    """FFmpeg exports allowed to run at the same time inside the API process."""

    return _positive_int_setting("MAX_CONCURRENT_EXPORTS", 1)


def max_pending_exports() -> int:
    """Running plus waiting exports accepted before new requests get a 503.

    Clients stop polling after about five minutes, so the queue must stay short
    enough for a waiting job to finish within that window.
    """

    return max(
        _positive_int_setting("MAX_PENDING_EXPORTS", 10),
        max_concurrent_exports(),
    )


def user_daily_export_limit() -> int:
    """Daily export quota for signed-in accounts without active VIP."""

    return _positive_int_setting("USER_DAILY_EXPORT_LIMIT", 15)


def is_beta_access() -> bool:
    """Free beta: AI voice for every signed-in account; clients hide VIP and prices."""

    return _boolean_setting("BETA_ACCESS", False)


def guest_daily_upload_limit() -> int:
    """Video uploads per guest IP and UTC day; picking a ready scene also uploads it."""

    return _positive_int_setting("GUEST_DAILY_UPLOAD_LIMIT", 60)


def user_daily_upload_limit() -> int:
    """Video uploads per signed-in account and UTC day (VIP and admin are not limited)."""

    return _positive_int_setting("USER_DAILY_UPLOAD_LIMIT", 100)


def min_free_disk_bytes() -> int:
    """New uploads are refused below this much free space, so running dubs can finish."""

    return _positive_int_setting("MIN_FREE_DISK_MB", 150) * MEGABYTE


def beta_daily_ai_limit() -> int:
    """AI dubs per account and UTC day during the beta (VIP and admin are not limited)."""

    return _positive_int_setting("BETA_DAILY_AI_DUBS", 3)


def elevenlabs_monthly_char_limit() -> int:
    """ElevenLabs characters per month after which non-VIP dubs use Edge voices."""

    return _positive_int_setting("ELEVENLABS_MONTHLY_CHAR_LIMIT", 30000)


def active_max_file_size_bytes() -> int:
    policy = public_demo_policy()
    return policy.max_file_size_bytes if policy.enabled else MAX_FILE_SIZE


def active_max_video_duration_seconds() -> float:
    policy = public_demo_policy()
    return policy.max_video_duration_seconds if policy.enabled else MAX_VIDEO_DURATION


def active_max_recording_size_bytes() -> int:
    policy = public_demo_policy()
    return policy.max_recording_size_bytes if policy.enabled else MAX_RECORDING_SIZE


def ensure_media_directories() -> None:
    for directory in (
        MEDIA_ROOT,
        UPLOAD_DIR,
        OUTPUT_DIR,
        AUDIO_DIR,
        SUBTITLE_DIR,
        RECORDING_DIR,
        TEMP_DIR,
        METADATA_DIR,
    ):
        directory.mkdir(parents=True, exist_ok=True)


# Bu depodan deploy edilmeyen, sahibi doğrulanamayan bir alan adı. CORS ve OAuth dönüşü
# bu listeye güvendiği için, ortam değişkeninde yazsa bile her zaman çıkarılır.
UNTRUSTED_ORIGINS = frozenset({"https://dublajlab.vercel.app"})


def allowed_origins() -> list[str]:
    raw_origins = os.getenv("ALLOWED_ORIGINS", "http://localhost:5173")
    origins = [origin.strip().rstrip("/") for origin in raw_origins.split(",") if origin.strip()]

    # Canlı ortam CORS blokajlarını çözmek için bilinen frontend originleri.
    for frontend_origin in (
        "https://www.dublajlab.com.tr",
        "https://dublajlab.com.tr",
        "https://dublajlab-sigma.vercel.app",
    ):
        if frontend_origin not in origins:
            origins.append(frontend_origin)

    return [origin for origin in origins if origin.lower() not in UNTRUSTED_ORIGINS]


KNOWN_ENVIRONMENTS = frozenset({"production", "staging", "development", "dev", "local", "test"})


def app_environment() -> str:
    """A misspelt value must not quietly switch the live server to development rules."""

    environment = os.getenv("APP_ENV", "").strip().lower() or "development"
    if environment not in KNOWN_ENVIRONMENTS:
        raise ValueError(
            f"APP_ENV değeri tanınmıyor: {environment!r}. Canlı sunucuda 'production' olmalı."
        )
    return environment


def database_url(default: str) -> str:
    """The live server must not open with an empty throwaway database."""

    # Checked first, so a misspelt APP_ENV stops the start before the database is touched.
    environment = app_environment()
    configured = os.getenv("DATABASE_URL", "").strip()
    if configured:
        return configured
    if environment == "production":
        raise ValueError("Canlı sunucuda DATABASE_URL ayarlanmalıdır; sunucu bu ayar olmadan açılmaz.")
    return default


def email_verification_required() -> bool:
    """Require ownership verification by default in production."""

    return _boolean_setting(
        "EMAIL_VERIFICATION_REQUIRED",
        app_environment() == "production",
    )


def discord_oauth_enabled() -> bool:
    """Allow Discord OAuth to be paused without removing its credentials."""

    return _boolean_setting(
        "DISCORD_OAUTH_ENABLED",
        app_environment() != "production",
    )


def email_verification_ttl_minutes() -> int:
    return _positive_int_setting("EMAIL_VERIFICATION_TTL_MINUTES", 60)


def password_reset_ttl_minutes() -> int:
    """Reset links grant account access, so keep them shorter than verification links."""

    return _positive_int_setting("PASSWORD_RESET_TTL_MINUTES", 30)


def moderation_alert_email() -> str | None:
    """Address that gets an e-mail about new content reports; empty turns it off."""

    return os.getenv("MODERATION_ALERT_EMAIL", "").strip() or None


def frontend_url() -> str:
    configured = os.getenv("FRONTEND_URL", "").strip().rstrip("/")
    if configured and not (
        app_environment() == "production" and "vercel.app" in configured
    ):
        return configured
    if app_environment() == "production":
        return "https://www.dublajlab.com.tr"
    return "http://localhost:5173"


def lip_sync_availability() -> tuple[bool, str | None]:
    """Return whether lip-sync may be exposed by this runtime."""

    if not LIPSYNC_ENABLED:
        return False, "Dudak senkronizasyonu özelliği şu anda kullanıma kapalıdır."
    if LIPSYNC_PROVIDER == "disabled":
        return False, "Dudak senkronizasyonu sağlayıcısı yapılandırılmamış."
    if app_environment() == "production" and LIPSYNC_PROVIDER == "local":
        return (
            False,
            "Yerel açık Wav2Lip modeli production ortamında ticari kullanım için etkinleştirilemez.",
        )
    if LIPSYNC_PROVIDER in {"modal", "api"}:
        return False, "Seçilen dudak senkronizasyonu sağlayıcısı henüz kullanıma hazır değil."
    return True, None


def maintenance_token() -> str | None:
    value = os.getenv("MAINTENANCE_TOKEN", "").strip()
    return value or None

def get_jwt_secret() -> str:
    secret = os.getenv("JWT_SECRET", "super_secret_dev_key_only")
    if app_environment() == "production" and secret == "super_secret_dev_key_only":
        raise ValueError("Production ortamında güçlü ve rastgele bir JWT_SECRET ayarlanmalıdır.")
    return secret

def get_jwt_algorithm() -> str:
    return os.getenv("JWT_ALGORITHM", "HS256")

def get_jwt_expire_minutes() -> int:
    return _positive_int_setting("ACCESS_TOKEN_EXPIRE_MINUTES", 4320)

def get_mobile_jwt_expire_minutes() -> int:
    """21 days; the app renews it while it is used.

    Keep it below 24.8 days: installed app versions hand the remaining time to
    setTimeout, which overflows above 2^31 ms.
    """
    return _positive_int_setting("MOBILE_TOKEN_EXPIRE_MINUTES", 21 * 24 * 60)

def is_shopier_enabled() -> bool:
    return _boolean_setting("SHOPIER_ENABLED", False)

def is_commercial_readiness_confirmed() -> bool:
    """Keep checkout disabled until legal and live-payment readiness is confirmed."""
    return _boolean_setting("COMMERCIAL_READINESS_CONFIRMED", False)

def is_checkout_available() -> bool:
    return is_shopier_enabled() and is_commercial_readiness_confirmed()

def is_product_metrics_enabled() -> bool:
    """Keep anonymous aggregate product metrics disabled until privacy notice is ready."""
    return _boolean_setting("PRODUCT_METRICS_ENABLED", False)

def get_shopier_api_key() -> str:
    return os.getenv("SHOPIER_API_KEY", "")

def get_shopier_api_secret() -> str:
    return os.getenv("SHOPIER_API_SECRET", "")

def get_shopier_payment_url() -> str:
    return os.getenv("SHOPIER_PAYMENT_URL", "").strip()

def get_vip_price_amount() -> int:
    return _positive_int_setting("VIP_PRICE_AMOUNT", 199)

def get_vip_price_currency() -> str:
    return os.getenv("VIP_PRICE_CURRENCY", "TRY").strip().upper() or "TRY"

def get_shopier_callback_secret() -> str:
    return os.getenv("SHOPIER_CALLBACK_SECRET", "")

def get_shopier_return_url() -> str:
    return os.getenv("SHOPIER_RETURN_URL", "http://localhost:5173/membership/success")

def get_shopier_cancel_url() -> str:
    return os.getenv("SHOPIER_CANCEL_URL", "http://localhost:5173/membership")

def get_redis_url() -> str | None:
    url = os.getenv("REDIS_URL", "").strip()
    if not url and app_environment() == "production":
        import logging
        logging.getLogger(__name__).warning("Production ortamında REDIS_URL ayarlanmamış! Memory fallback kullanılıyor (veriler restart'ta silinir).")
    return url or None
