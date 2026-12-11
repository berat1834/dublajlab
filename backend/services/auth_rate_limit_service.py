from __future__ import annotations

from collections import defaultdict, deque
from threading import RLock
from time import time

from fastapi import HTTPException, status


class AuthAttemptLimiter:
    """Small process-local failed-login limiter; production multi-worker limits need Redis."""

    def __init__(
        self,
        max_attempts: int = 10,
        window_seconds: int = 900,
        detail: str = "Çok fazla başarısız giriş denemesi yapıldı. Lütfen daha sonra tekrar deneyin.",
    ) -> None:
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self.detail = detail
        self._attempts: dict[str, deque[float]] = defaultdict(deque)
        self._lock = RLock()

    def _active_attempts(self, key: str, now: float) -> deque[float]:
        attempts = self._attempts[key]
        cutoff = now - self.window_seconds
        while attempts and attempts[0] <= cutoff:
            attempts.popleft()
        return attempts

    def enforce(self, key: str) -> None:
        now = time()
        with self._lock:
            attempts = self._active_attempts(key, now)
            if len(attempts) < self.max_attempts:
                return
            retry_after = max(1, int(attempts[0] + self.window_seconds - now))
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=self.detail,
            headers={"Retry-After": str(retry_after)},
        )

    def record_failure(self, key: str) -> None:
        now = time()
        with self._lock:
            self._active_attempts(key, now).append(now)

    def clear(self, key: str) -> None:
        with self._lock:
            self._attempts.pop(key, None)

    def reset(self) -> None:
        with self._lock:
            self._attempts.clear()


auth_attempt_limiter = AuthAttemptLimiter()

# Every reset request counts (not only failures) so the endpoint cannot be used
# to flood a victim's inbox or burn the Resend quota.
password_reset_request_limiter = AuthAttemptLimiter(
    max_attempts=5,
    window_seconds=900,
    detail="Çok fazla parola sıfırlama isteği gönderildi. Lütfen biraz sonra tekrar deneyin.",
)

# Kayıt ve doğrulama e-postası istekleri de e-posta gönderir; her istek sayılır ki
# bu uç noktalar birinin gelen kutusunu doldurmak veya Resend kotasını bitirmek için
# kullanılamasın.
verification_email_limiter = AuthAttemptLimiter(
    max_attempts=3,
    window_seconds=900,
    detail="Çok fazla doğrulama e-postası istendi. Lütfen biraz sonra tekrar deneyin.",
)
registration_limiter = AuthAttemptLimiter(
    max_attempts=10,
    window_seconds=3600,
    detail="Bu ağdan çok fazla kayıt denemesi yapıldı. Lütfen daha sonra tekrar deneyin.",
)
comment_burst_limiter = AuthAttemptLimiter(
    max_attempts=5,
    window_seconds=60,
    detail="Çok hızlı yorum gönderiyorsun. Lütfen bir dakika sonra tekrar dene.",
)
# Tek IP'den çok sayıda farklı e-postayla deneme (credential stuffing) için ek sınır.
# Ofis/kampüs gibi ortak ağlar etkilenmesin diye eşik geniş tutulur.
login_ip_limiter = AuthAttemptLimiter(max_attempts=50, window_seconds=900)
