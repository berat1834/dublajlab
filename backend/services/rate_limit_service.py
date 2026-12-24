from __future__ import annotations

import ipaddress
import hashlib
from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone
from threading import RLock
from typing import Callable

from fastapi import HTTPException, Request, status
from backend.config import (
    beta_daily_ai_limit,
    get_redis_url,
    guest_daily_upload_limit,
    public_demo_policy,
    user_daily_export_limit,
    user_daily_upload_limit,
)
from backend.services.membership_service import has_active_vip
import redis.asyncio as redis


@dataclass(frozen=True)
class RateLimitResult:
    allowed: bool
    remaining: int
    retry_after_seconds: int


class DailyExportRateLimiter:
    """Thread-safe, process-local export counter grouped by UTC calendar day."""

    def __init__(self, clock: Callable[[], datetime] | None = None) -> None:
        self._clock = clock or (lambda: datetime.now(timezone.utc))
        self._counts: dict[tuple[str, str, str], int] = {}
        self._lock = RLock()
        
        redis_url = get_redis_url()
        self._redis = redis.from_url(redis_url, decode_responses=True) if redis_url else None

    async def consume(
        self,
        client_id: str,
        limit: int,
        *,
        namespace: str = "export",
    ) -> RateLimitResult:
        if limit < 1:
            raise ValueError("İstek limiti en az 1 olmalıdır.")
        if not namespace.isalnum():
            raise ValueError("Rate limit namespace geçersiz.")

        now = self._clock()
        if now.tzinfo is None:
            now = now.replace(tzinfo=timezone.utc)
        now = now.astimezone(timezone.utc)
        day = now.date().isoformat()
        reset_at = datetime.combine(
            now.date() + timedelta(days=1),
            time.min,
            tzinfo=timezone.utc,
        )
        retry_after = max(1, int((reset_at - now).total_seconds()))
        client_key = hashlib.sha256(client_id.encode("utf-8")).hexdigest()
        redis_key = f"rate_limit:{namespace}:{client_key}:{day}"
        mem_key = (namespace, client_key, day)

        if self._redis:
            try:
                current = await self._redis.get(redis_key)
                if current and int(current) >= limit:
                    return RateLimitResult(False, 0, retry_after)
                
                pipeline = self._redis.pipeline()
                pipeline.incr(redis_key)
                pipeline.expire(redis_key, retry_after)
                result = await pipeline.execute()
                current_count = int(result[0])
                
                if current_count > limit:
                    return RateLimitResult(False, 0, retry_after)
                    
                return RateLimitResult(True, limit - current_count, retry_after)
            except Exception as e:
                import logging
                logging.getLogger(__name__).error(f"Redis rate limit error: {e}")

        with self._lock:
            self._counts = {
                stored_key: count
                for stored_key, count in self._counts.items()
                if stored_key[2] == day
            }
            current = self._counts.get(mem_key, 0)
            if current >= limit:
                return RateLimitResult(False, 0, retry_after)
            current += 1
            self._counts[mem_key] = current
            return RateLimitResult(True, limit - current, retry_after)

    async def refund(self, client_id: str, *, namespace: str) -> None:
        """Gives back one use from today, e.g. when the job failed on our side."""

        day = self._clock().astimezone(timezone.utc).date().isoformat()
        client_key = hashlib.sha256(client_id.encode("utf-8")).hexdigest()
        if self._redis:
            try:
                redis_key = f"rate_limit:{namespace}:{client_key}:{day}"
                if int(await self._redis.get(redis_key) or 0) > 0:
                    await self._redis.decr(redis_key)
                return
            except Exception as e:
                import logging
                logging.getLogger(__name__).error(f"Redis rate limit error: {e}")
        with self._lock:
            mem_key = (namespace, client_key, day)
            if self._counts.get(mem_key, 0) > 0:
                self._counts[mem_key] -= 1

    async def reset(self) -> None:
        """Clears counters for tests and controlled application maintenance."""

        with self._lock:
            self._counts.clear()
            
        if self._redis:
            try:
                keys = await self._redis.keys("rate_limit:*")
                if keys:
                    await self._redis.delete(*keys)
            except Exception:
                pass


# https://www.cloudflare.com/ips (checked 2026-12-24)
_CLOUDFLARE_NETWORKS = tuple(
    ipaddress.ip_network(network)
    for network in (
        "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22",
        "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20",
        "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
        "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
        "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32",
        "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32",
    )
)


def _is_cloudflare(value: str) -> bool:
    try:
        address = ipaddress.ip_address(value)
    except ValueError:
        return False
    return any(address in network for network in _CLOUDFLARE_NETWORKS)


def _limit_key(value: str) -> str:
    """One IPv6 home owns a whole /64, so its addresses count as one visitor."""

    address = ipaddress.ip_address(value)
    if address.version == 6:
        if address.ipv4_mapped:
            return str(address.ipv4_mapped)
        return str(ipaddress.ip_network((address, 64), strict=False).network_address)
    return str(address)


def resolve_client_ip(request: Request, trust_proxy_headers: bool = False) -> str:
    """Uses proxy headers only when a trusted reverse proxy is configured.

    Railway replaces X-Forwarded-For itself, so its first entry is whoever connected
    to Railway. When that is Cloudflare, the visitor is in CF-Connecting-IP. Anyone
    else can send that header too, so it is ignored for all other connections.
    """

    candidates: list[str] = []
    if trust_proxy_headers:
        forwarded_for = request.headers.get("X-Forwarded-For", "")
        if forwarded_for:
            connected = forwarded_for.split(",", 1)[0].strip()
            if _is_cloudflare(connected):
                candidates.append(request.headers.get("CF-Connecting-IP", "").strip())
            candidates.append(connected)
    if request.client and request.client.host:
        candidates.append(request.client.host.strip())

    for candidate in candidates:
        try:
            return _limit_key(candidate)
        except ValueError:
            if candidate and candidate.lower() == "testclient":
                return candidate.lower()
    return "unknown"


export_rate_limiter = DailyExportRateLimiter()


USER_EXPORT_NAMESPACE = "userexport"
GUEST_EXPORT_NAMESPACE = "export"

# One daily use taken from a counter: (client id, namespace). Given back when the
# dub fails on our side.
QuotaUse = tuple[str, str]


async def refund_uses(uses: list[QuotaUse]) -> None:
    for client_id, namespace in uses:
        await export_rate_limiter.refund(client_id, namespace=namespace)


async def enforce_user_export_limit(current_user: object) -> QuotaUse | None:
    """Applies the daily export quota of signed-in accounts without VIP."""

    # has_active_vip also covers admin accounts.
    if has_active_vip(current_user):
        return None
    user_id = getattr(current_user, "id", None)
    if not user_id:
        return None

    limit = user_daily_export_limit()
    result = await export_rate_limiter.consume(
        str(user_id),
        limit,
        namespace=USER_EXPORT_NAMESPACE,
    )
    if result.allowed:
        return (str(user_id), USER_EXPORT_NAMESPACE)

    raise HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail=(
            f"Bugünlük video oluşturma hakkını doldurdun (günde {limit}). "
            "Yarın tekrar deneyebilirsin."
        ),
        headers={"Retry-After": str(result.retry_after_seconds)},
    )


UPLOAD_NAMESPACE = "upload"


async def enforce_upload_limit(request: Request, current_user: object | None) -> QuotaUse | None:
    """Caps video uploads per day, so nobody can fill the server's disk."""

    if current_user is not None and has_active_vip(current_user):
        return None
    user_id = getattr(current_user, "id", None) if current_user is not None else None
    if user_id:
        client_id, limit = f"user:{user_id}", user_daily_upload_limit()
    else:
        trust_proxy = public_demo_policy().trust_proxy_headers
        client_id, limit = f"ip:{resolve_client_ip(request, trust_proxy)}", guest_daily_upload_limit()
    result = await export_rate_limiter.consume(client_id, limit, namespace=UPLOAD_NAMESPACE)
    if result.allowed:
        return (client_id, UPLOAD_NAMESPACE)
    raise HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail=(
            f"Bugün çok fazla video yükledin (günde {limit}). "
            "Yarın tekrar deneyebilirsin."
        ),
        headers={"Retry-After": str(result.retry_after_seconds)},
    )


AI_DUB_NAMESPACE = "betaai"


async def enforce_beta_ai_limit(current_user: object) -> QuotaUse:
    """Applies the daily AI dub quota of beta accounts (no VIP)."""

    limit = beta_daily_ai_limit()
    result = await export_rate_limiter.consume(str(current_user.id), limit, namespace=AI_DUB_NAMESPACE)
    if result.allowed:
        return (str(current_user.id), AI_DUB_NAMESPACE)
    raise HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail=(
            f"Bugünlük AI dublaj hakkını doldurdun (günde {limit}). "
            "Yarın tekrar deneyebilir ya da kendi sesinle dublaj yapabilirsin."
        ),
        headers={"Retry-After": str(result.retry_after_seconds)},
    )


async def enforce_public_demo_export_limit(
    request: Request,
    current_user: object | None = None,
) -> QuotaUse | None:
    # The daily IP quota protects the anonymous public demo. Authenticated
    # accounts use a per-account quota instead, so people sharing one network
    # (office, campus) are not blocked by each other.
    if current_user is not None:
        return await enforce_user_export_limit(current_user)

    policy = public_demo_policy()
    if not policy.enabled:
        return None

    client_ip = resolve_client_ip(request, policy.trust_proxy_headers)
    result = await export_rate_limiter.consume(
        client_ip,
        policy.max_exports_per_ip_per_day,
        namespace=GUEST_EXPORT_NAMESPACE,
    )
    if result.allowed:
        return (client_ip, GUEST_EXPORT_NAMESPACE)

    raise HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail=(
            "Misafir olarak bugünlük video sınırına ulaştın "
            f"(günde {policy.max_exports_per_ip_per_day}). "
            "Ücretsiz üye olarak devam edebilir ya da yarın tekrar deneyebilirsin."
        ),
        headers={"Retry-After": str(result.retry_after_seconds)},
    )
