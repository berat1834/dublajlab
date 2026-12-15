from __future__ import annotations

from collections import deque
from threading import RLock
from time import time

from fastapi import HTTPException, status


# Above this many keys, expired ones are dropped before a new one is added.
PRUNE_AT_KEYS = 5000
PRUNE_EVERY_SECONDS = 60


class AuthAttemptLimiter:
    """Small process-local failed-login limiter; production multi-worker limits need Redis."""

    def __init__(
        self,
        max_attempts: int = 10,
        window_seconds: int = 900,
        detail: str = "Çok fazla hatalı giriş denemesi oldu. Birkaç dakika sonra tekrar dene.",
    ) -> None:
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self.detail = detail
        self._attempts: dict[str, deque[float]] = {}
        self._lock = RLock()
        self._pruned_at = 0.0

    def _trim(self, attempts: deque[float], now: float) -> deque[float]:
        cutoff = now - self.window_seconds
        while attempts and attempts[0] <= cutoff:
            attempts.popleft()
        return attempts

    def _prune(self, now: float) -> None:
        """Drops keys without recent attempts, so random e-mails cannot fill the memory."""
        for key in [key for key, attempts in self._attempts.items() if not self._trim(attempts, now)]:
            del self._attempts[key]

    def enforce(self, key: str) -> None:
        now = time()
        with self._lock:
            # Reading must not create an entry for every new key.
            attempts = self._trim(self._attempts.get(key, deque()), now)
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
            # At most once a minute, so many live keys cannot make every attempt slow.
            if len(self._attempts) >= PRUNE_AT_KEYS and now - self._pruned_at >= PRUNE_EVERY_SECONDS:
                self._pruned_at = now
                self._prune(now)
            self._trim(self._attempts.setdefault(key, deque()), now).append(now)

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
    detail="Çok fazla şifre sıfırlama isteği gönderildi. Biraz sonra tekrar dene.",
)

# Kayıt ve doğrulama e-postası istekleri de e-posta gönderir; her istek sayılır ki
# bu uç noktalar birinin gelen kutusunu doldurmak veya Resend kotasını bitirmek için
# kullanılamasın.
verification_email_limiter = AuthAttemptLimiter(
    max_attempts=3,
    window_seconds=900,
    detail="Çok fazla doğrulama e-postası istendi. Biraz sonra tekrar dene.",
)
registration_limiter = AuthAttemptLimiter(
    max_attempts=10,
    window_seconds=3600,
    detail="Bu ağdan çok fazla kayıt denemesi yapıldı. Biraz sonra tekrar dene.",
)
comment_burst_limiter = AuthAttemptLimiter(
    max_attempts=5,
    window_seconds=60,
    detail="Çok hızlı yorum gönderiyorsun. Bir dakika sonra tekrar dene.",
)
# Tek IP'den çok sayıda farklı e-postayla deneme (credential stuffing) için ek sınır.
# Ofis/kampüs gibi ortak ağlar etkilenmesin diye eşik geniş tutulur.
login_ip_limiter = AuthAttemptLimiter(max_attempts=50, window_seconds=900)
