"""Monthly ElevenLabs character budget for accounts without VIP.

While the beta gives AI voice to every signed-in user, one busy day could spend
the whole monthly ElevenLabs plan. All ElevenLabs characters are counted per
UTC month; once the limit is reached, non-VIP dubs use the free Edge voices.
VIP and admin jobs are counted too but never blocked.
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import datetime, timezone

import redis.asyncio as redis

from backend.config import elevenlabs_monthly_char_limit, get_redis_url


logger = logging.getLogger(__name__)
_KEEP_SECONDS = 62 * 24 * 3600
_limited: ContextVar[bool] = ContextVar("voice_budget_limited", default=False)


@contextmanager
def limited_voice_budget(active: bool = True) -> Iterator[None]:
    """Voices generated inside this block stop using ElevenLabs when the budget is spent."""

    token = _limited.set(active)
    try:
        yield
    finally:
        _limited.reset(token)


class VoiceBudget:
    def __init__(self, clock: Callable[[], datetime] | None = None) -> None:
        self._clock = clock or (lambda: datetime.now(timezone.utc))
        self._local: dict[str, int] = {}
        redis_url = get_redis_url()
        self._redis = redis.from_url(redis_url, decode_responses=True) if redis_url else None

    def _key(self) -> str:
        return f"voice_chars:{self._clock():%Y-%m}"

    async def used(self) -> int:
        key = self._key()
        if self._redis:
            try:
                return max(int(await self._redis.get(key) or 0), self._local.get(key, 0))
            except Exception as error:
                logger.error("Voice budget read failed: %s", error)
        return self._local.get(key, 0)

    async def allows(self, characters: int) -> bool:
        if not _limited.get():
            return True
        return await self.used() + characters <= elevenlabs_monthly_char_limit()

    async def add(self, characters: int) -> None:
        key = self._key()
        self._local = {key: self._local.get(key, 0) + characters}
        if self._redis:
            try:
                await self._redis.incrby(key, characters)
                await self._redis.expire(key, _KEEP_SECONDS)
            except Exception as error:
                logger.error("Voice budget write failed: %s", error)


voice_budget = VoiceBudget()
