from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from starlette.requests import Request

from backend.services.rate_limit_service import (
    DailyExportRateLimiter,
    enforce_public_demo_export_limit,
    export_rate_limiter,
    resolve_client_ip,
)


def _request(
    remote_ip: str,
    forwarded_for: str | None = None,
    authorization: str | None = None,
    cf_connecting_ip: str | None = None,
) -> Request:
    headers = []
    if cf_connecting_ip:
        headers.append((b"cf-connecting-ip", cf_connecting_ip.encode("ascii")))
    if forwarded_for:
        headers.append((b"x-forwarded-for", forwarded_for.encode("ascii")))
    if authorization:
        headers.append((b"authorization", authorization.encode("ascii")))
    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/api/jobs/dubbing-ai",
            "headers": headers,
            "client": (remote_ip, 12345),
        }
    )


@pytest.mark.asyncio
async def test_daily_export_limiter_blocks_after_limit() -> None:
    now = datetime(2026, 9, 25, 12, 0, tzinfo=timezone.utc)
    limiter = DailyExportRateLimiter(lambda: now)

    first = await limiter.consume("203.0.113.10", 2)
    second = await limiter.consume("203.0.113.10", 2)
    blocked = await limiter.consume("203.0.113.10", 2)

    assert first.allowed is True
    assert first.remaining == 1
    assert second.allowed is True
    assert second.remaining == 0
    assert blocked.allowed is False
    assert blocked.remaining == 0
    assert blocked.retry_after_seconds == 12 * 60 * 60


@pytest.mark.asyncio
async def test_daily_export_limiter_resets_on_next_utc_day() -> None:
    current = [datetime(2026, 9, 25, 23, 59, tzinfo=timezone.utc)]
    limiter = DailyExportRateLimiter(lambda: current[0])

    assert (await limiter.consume("203.0.113.20", 1)).allowed is True
    assert (await limiter.consume("203.0.113.20", 1)).allowed is False

    current[0] += timedelta(minutes=2)

    assert (await limiter.consume("203.0.113.20", 1)).allowed is True


@pytest.mark.asyncio
async def test_authenticated_user_bypasses_public_demo_export_limit(monkeypatch) -> None:
    monkeypatch.setenv("PUBLIC_DEMO_MODE", "true")
    monkeypatch.setenv("DEMO_MAX_EXPORTS_PER_IP_PER_DAY", "1")
    await export_rate_limiter.reset()
    request = _request("203.0.113.40")
    user = SimpleNamespace(
        id="free-user-1",
        role="user",
        membership_tier="free",
        membership_expires_at=None,
    )

    await enforce_public_demo_export_limit(request, user)
    await enforce_public_demo_export_limit(request, user)
    regular_request = _request("203.0.113.41")
    await enforce_public_demo_export_limit(regular_request)
    with pytest.raises(HTTPException) as error:
        await enforce_public_demo_export_limit(regular_request)

    assert error.value.status_code == 429
    await export_rate_limiter.reset()


def test_forwarded_ip_is_used_only_when_proxy_headers_are_trusted() -> None:
    request = _request("192.0.2.50", "203.0.113.30, 192.0.2.10")

    assert resolve_client_ip(request, trust_proxy_headers=False) == "192.0.2.50"
    assert resolve_client_ip(request, trust_proxy_headers=True) == "203.0.113.30"


def test_visitor_behind_cloudflare_is_read_from_its_header() -> None:
    request = _request("162.158.1.1", "162.158.1.1, 10.0.0.1", cf_connecting_ip="203.0.113.30")

    assert resolve_client_ip(request, trust_proxy_headers=True) == "203.0.113.30"


def test_cloudflare_header_is_ignored_when_someone_else_connects() -> None:
    # A visitor calling the Railway address directly with a made-up header.
    request = _request("198.51.100.7", "198.51.100.7, 10.0.0.1", cf_connecting_ip="203.0.113.30")

    assert resolve_client_ip(request, trust_proxy_headers=True) == "198.51.100.7"
    assert resolve_client_ip(request, trust_proxy_headers=False) == "198.51.100.7"


@pytest.mark.parametrize("header", [None, "not-an-ip"])
def test_cloudflare_without_a_usable_header_falls_back_to_its_address(header) -> None:
    request = _request("162.158.1.1", "162.158.1.1", cf_connecting_ip=header)

    assert resolve_client_ip(request, trust_proxy_headers=True) == "162.158.1.1"


def test_addresses_of_one_ipv6_home_count_as_one_visitor() -> None:
    def seen(address: str) -> str:
        request = _request("162.158.1.1", "162.158.1.1", cf_connecting_ip=address)
        return resolve_client_ip(request, trust_proxy_headers=True)

    assert seen("2001:db8:1:2::1") == seen("2001:db8:1:2:ffff::9") == "2001:db8:1:2::"
    assert seen("2001:db8:1:3::1") != seen("2001:db8:1:2::1")
    assert seen("::ffff:203.0.113.30") == "203.0.113.30"
