from __future__ import annotations

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.routers import video as video_router
from backend.services import auto_timeline
from backend.services.auto_timeline import (
    SpeechWord,
    Utterance,
    estimate_seconds,
    group_utterances,
    place_by_estimate,
    place_on_utterances,
)


client = TestClient(app)


def test_estimate_ignores_speaker_and_tags() -> None:
    assert estimate_seconds("Tavşan: [bağırarak] Ne yapıyorsunuz siz?!") == estimate_seconds("Ne yapıyorsunuz siz?!")
    assert estimate_seconds("Ah") == auto_timeline.MIN_LINE_SECONDS
    assert estimate_seconds("a" * 500) == auto_timeline.MAX_LINE_SECONDS


def test_place_by_estimate_spreads_lines_without_overlap() -> None:
    slots = place_by_estimate(["Sincap: Bugün bu kelebek benim!", "Tavşan: Ne yapıyorsunuz siz?!"], 18)
    assert len(slots) == 2
    (s1, e1), (s2, e2) = slots
    assert 0 < s1 < e1 < s2 < e2 <= 18
    # Even gaps before, between and after the lines.
    assert s1 == pytest.approx(s2 - e1, abs=0.02)
    assert s1 == pytest.approx(18 - e2, abs=0.02)


def test_place_by_estimate_squeezes_too_much_text() -> None:
    slots = place_by_estimate(["a" * 200, "b" * 200, "c" * 200], 6)
    assert slots[-1][1] <= 6
    assert all(start < end for start, end in slots)
    assert all(slots[i][1] <= slots[i + 1][0] for i in range(len(slots) - 1))


def test_group_utterances_splits_on_pause_and_speaker() -> None:
    words = [
        SpeechWord(1.0, 1.4, "s0"), SpeechWord(1.5, 2.0, "s0"),  # one utterance
        SpeechWord(3.0, 3.5, "s0"),  # long pause
        SpeechWord(3.6, 4.0, "s1"),  # new speaker
    ]
    assert group_utterances(words) == [
        Utterance(1.0, 2.0, "s0"), Utterance(3.0, 3.5, "s0"), Utterance(3.6, 4.0, "s1"),
    ]


def test_lines_follow_speech_merging_extra_utterances() -> None:
    utterances = [Utterance(1.0, 2.0), Utterance(2.2, 3.0), Utterance(8.0, 10.0)]
    slots = place_on_utterances(["Bir iki üç", "Dört beş altı yedi"], utterances, 18)
    assert slots is not None
    assert slots[0][0] == 1.0 and slots[0][1] <= 8.0
    assert slots[1][0] == 8.0


def test_long_utterance_is_split_for_more_lines() -> None:
    slots = place_on_utterances(["A", "B"], [Utterance(2.0, 8.0)], 10)
    assert slots == [(2.0, 4.95), (5.0, 8.0)]


def test_too_little_speech_returns_none() -> None:
    assert place_on_utterances(["A", "B", "C"], [Utterance(1.0, 1.5)], 10) is None
    assert place_on_utterances(["A"], [], 10) is None


def _video(monkeypatch: pytest.MonkeyPatch, metadata: dict) -> str:
    video_id = str(uuid4())
    saved: list[dict] = []
    monkeypatch.setattr(video_router.storage_service, "get_video_metadata", lambda _id: metadata)
    monkeypatch.setattr(video_router.storage_service, "save_video_metadata", lambda _id, data: saved.append(dict(data)))
    monkeypatch.setattr(video_router.storage_service, "get_video_path", lambda _id: "/tmp/source.mp4")
    return video_id


def test_anonymous_user_gets_estimate_without_transcription(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ELEVENLABS_API_KEY", "test-key")

    async def must_not_transcribe(*_args):
        raise AssertionError("STT must stay VIP-only")

    monkeypatch.setattr(auto_timeline, "transcribe_words", must_not_transcribe)
    video_id = _video(monkeypatch, {"duration_seconds": 18.0, "has_audio": True})

    response = client.post("/api/video/auto-timeline", json={"video_id": video_id, "lines": ["Bir", "İki"]})

    assert response.status_code == 200
    assert response.json()["method"] == "estimate"
    assert len(response.json()["slots"]) == 2


def test_vip_user_gets_lines_on_speech_and_result_is_cached(
    monkeypatch: pytest.MonkeyPatch, auth_headers_factory
) -> None:
    monkeypatch.setenv("ELEVENLABS_API_KEY", "test-key")
    calls: list[str] = []

    async def fake_transcribe(_path, api_key):
        calls.append(api_key)
        return [SpeechWord(2.0, 3.0, "s0"), SpeechWord(9.0, 11.0, "s1")]

    monkeypatch.setattr(auto_timeline, "transcribe_words", fake_transcribe)
    monkeypatch.setattr(video_router.ffmpeg_service, "extract_speech_audio", lambda _video, out: out)
    metadata = {"duration_seconds": 18.0, "has_audio": True}
    video_id = _video(monkeypatch, metadata)
    headers = auth_headers_factory(membership_tier="vip")

    first = client.post("/api/video/auto-timeline", headers=headers, json={"video_id": video_id, "lines": ["Sincap: Selam!", "Tavşan: Hey?!"]})
    second = client.post("/api/video/auto-timeline", headers=headers, json={"video_id": video_id, "lines": ["Sincap: Selam!", "Tavşan: Hey?!"]})

    assert first.status_code == 200
    assert first.json()["method"] == "speech"
    assert [slot["start"] for slot in first.json()["slots"]] == [2.0, 9.0]
    assert second.json() == first.json()
    assert calls == ["test-key"]
    assert metadata["speech_words"] == [[2.0, 3.0, "s0"], [9.0, 11.0, "s1"]]


def test_other_users_video_is_hidden(monkeypatch: pytest.MonkeyPatch, auth_headers_factory) -> None:
    video_id = _video(monkeypatch, {"duration_seconds": 10.0, "owner_user_id": "someone-else"})
    response = client.post(
        "/api/video/auto-timeline",
        headers=auth_headers_factory(),
        json={"video_id": video_id, "lines": ["Bir"]},
    )
    assert response.status_code == 404


def test_empty_line_is_rejected() -> None:
    response = client.post("/api/video/auto-timeline", json={"video_id": str(uuid4()), "lines": ["Bir", "  "]})
    assert response.status_code == 422
