from __future__ import annotations

from collections.abc import Iterable
from typing import Protocol


TIMELINE_OVERLAP_ERROR = (
    "Repliklerin zaman aralıkları çakışıyor. "
    "Her replik, önceki replik bittikten sonra başlamalıdır."
)
TIMELINE_OVERLAP_EPSILON_SECONDS = 0.001


class TimelineInterval(Protocol):
    id: str
    start: float
    end: float


def timeline_has_overlaps(lines: Iterable[TimelineInterval]) -> bool:
    ordered = sorted(lines, key=lambda line: (line.start, line.end))
    if not ordered:
        return False

    active = ordered[0]
    for current in ordered[1:]:
        if current.start < active.end - TIMELINE_OVERLAP_EPSILON_SECONDS:
            return True
        if current.end > active.end:
            active = current
    return False
