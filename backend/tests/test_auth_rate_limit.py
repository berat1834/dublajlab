import pytest
from fastapi import HTTPException

from backend.services.auth_rate_limit_service import AuthAttemptLimiter


def test_failed_login_attempts_are_limited():
    limiter = AuthAttemptLimiter(max_attempts=2, window_seconds=900)
    limiter.record_failure("ip:user@example.com")
    limiter.record_failure("ip:user@example.com")

    with pytest.raises(HTTPException) as exc_info:
        limiter.enforce("ip:user@example.com")

    assert exc_info.value.status_code == 429
    assert exc_info.value.headers["Retry-After"]


def test_successful_login_can_clear_failed_attempts():
    limiter = AuthAttemptLimiter(max_attempts=1, window_seconds=900)
    limiter.record_failure("ip:user@example.com")
    limiter.clear("ip:user@example.com")

    limiter.enforce("ip:user@example.com")


def test_limiter_does_not_keep_a_key_for_every_address_it_saw(monkeypatch) -> None:
    from backend.services import auth_rate_limit_service as limits

    limiter = limits.AuthAttemptLimiter(max_attempts=3, window_seconds=60)
    clock = [1000.0]
    monkeypatch.setattr(limits, "time", lambda: clock[0])
    monkeypatch.setattr(limits, "PRUNE_AT_KEYS", 10)

    for index in range(100):
        limiter.enforce(f"ip:random-{index}@example.com")  # reading adds nothing
    assert limiter._attempts == {}

    for index in range(10):
        limiter.record_failure(f"old-{index}")
    clock[0] += 120  # the old attempts are outside the window now
    limiter.record_failure("new")

    assert set(limiter._attempts) == {"new"}
