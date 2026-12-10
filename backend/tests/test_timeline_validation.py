from backend.models import DubbingLine
from backend.services.timeline_validation import timeline_has_overlaps


def test_timeline_overlap_is_detected() -> None:
    assert timeline_has_overlaps(
        [
            DubbingLine(id="line-1", start=0, end=3, text="Bir"),
            DubbingLine(id="line-2", start=2.5, end=4, text="İki"),
        ]
    )


def test_adjacent_timeline_intervals_are_allowed() -> None:
    assert not timeline_has_overlaps(
        [
            DubbingLine(id="line-1", start=0, end=3, text="Bir"),
            DubbingLine(id="line-2", start=3, end=5.21, text="İki"),
        ]
    )
