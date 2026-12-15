from __future__ import annotations

from pathlib import Path

import httpx
import pytest

from backend.models import VoiceStyle
from backend.services import tts_service as tts_module
from backend.services.tts_service import TTSService, elevenlabs_voice
from backend.services.voice_script import parse_line


class FakeResponse:
    def __init__(self, status_code: int, content: bytes = b"", text: str = "") -> None:
        self.status_code = status_code
        self.content = content
        self.text = text


def fake_client(responses: list[FakeResponse], calls: list[dict]):
    class FakeAsyncClient:
        def __init__(self, **_kwargs) -> None:
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args) -> None:
            return None

        async def post(self, url, params=None, headers=None, json=None):
            calls.append({"url": url, "params": params, "headers": headers, "json": json})
            return responses.pop(0)

    return FakeAsyncClient


@pytest.mark.asyncio
async def test_elevenlabs_is_used_first_with_expressive_text(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    calls: list[dict] = []
    monkeypatch.setenv("ELEVENLABS_API_KEY", "test-key")
    monkeypatch.setattr(httpx, "AsyncClient", fake_client([FakeResponse(200, b"mp3")], calls))
    output = tmp_path / "line.mp3"

    provider = await TTSService().synthesize_line(
        parse_line("Tavşan: Ne yapıyorsunuz siz?!"), VoiceStyle.DRAMATIC, output, speaker_slot=1
    )

    assert provider == "elevenlabs"
    assert output.read_bytes() == b"mp3"
    assert calls[0]["json"]["text"] == "[shouting] Ne yapıyorsunuz siz?!"
    assert calls[0]["json"]["model_id"] == "eleven_v4"
    assert calls[0]["json"]["voice_settings"] == {"stability": 0.25}
    assert calls[0]["headers"]["xi-api-key"] == "test-key"
    assert calls[0]["url"].endswith("/" + elevenlabs_voice(VoiceStyle.DRAMATIC, 1))


@pytest.mark.asyncio
async def test_rejected_model_falls_back_to_v3_and_is_not_asked_again(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    calls: list[dict] = []
    monkeypatch.setenv("ELEVENLABS_API_KEY", "test-key")
    replies = [FakeResponse(400, text="model_not_supported"), FakeResponse(200, b"one"), FakeResponse(200, b"two")]
    monkeypatch.setattr(httpx, "AsyncClient", fake_client(replies, calls))
    service = TTSService()

    for text in ("[sinirli] Sen kimsin?", "Merhaba."):
        assert await service.synthesize_line(parse_line(text), VoiceStyle.DRAMATIC, tmp_path / "a.mp3") == "elevenlabs"

    sent = [(call["json"]["model_id"], call["json"]["voice_settings"]["stability"]) for call in calls]
    assert sent == [("eleven_v4", 0.25), ("eleven_v3", 0.0), ("eleven_v3", 0.5)]
    assert service.last_elevenlabs_model == "eleven_v3"


@pytest.mark.asyncio
async def test_elevenlabs_failure_falls_back_to_edge_with_plain_text(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    calls: list[dict] = []
    edge_texts: list[str] = []
    monkeypatch.setenv("ELEVENLABS_API_KEY", "test-key")
    monkeypatch.setattr(
        httpx, "AsyncClient", fake_client([FakeResponse(401, text='{"detail":"quota_exceeded"}')], calls)
    )

    class Communicator:
        def __init__(self, text: str, **_kwargs) -> None:
            edge_texts.append(text)

        async def save(self, destination: str) -> None:
            Path(destination).write_bytes(b"edge")

    monkeypatch.setattr(tts_module.edge_tts, "Communicate", Communicator)
    output = tmp_path / "line.mp3"

    service = TTSService()
    provider = await service.synthesize_line(parse_line("[bağırarak] Defol!"), VoiceStyle.ROBOT, output)

    assert provider == "edge"
    assert service.provider_of(output) == "edge"
    assert edge_texts == ["Defol!"]


@pytest.mark.asyncio
async def test_edge_is_retried_after_the_cooldown(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.delenv("ELEVENLABS_API_KEY", raising=False)
    attempts = 0

    class FlakyCommunicator:
        def __init__(self, **_kwargs) -> None:
            nonlocal attempts
            attempts += 1

        async def save(self, destination: str) -> None:
            if attempts == 1:
                raise RuntimeError("websocket closed")
            Path(destination).write_bytes(b"edge")

    def fake_fallback(_text: str, _style: VoiceStyle, destination: Path) -> None:
        destination.write_bytes(b"gtts")

    clock = [1000.0]
    monkeypatch.setattr(tts_module.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(tts_module.edge_tts, "Communicate", FlakyCommunicator)
    monkeypatch.setattr(TTSService, "_generate_fallback", staticmethod(fake_fallback))
    service = TTSService()

    first = await service.synthesize_line(parse_line("Bir"), VoiceStyle.ANNOUNCER, tmp_path / "1.mp3")
    second = await service.synthesize_line(parse_line("İki"), VoiceStyle.ANNOUNCER, tmp_path / "2.mp3")
    clock[0] += tts_module.EDGE_RETRY_AFTER_SECONDS + 1
    third = await service.synthesize_line(parse_line("Üç"), VoiceStyle.ANNOUNCER, tmp_path / "3.mp3")

    assert (first, second, third) == ("gtts", "gtts", "edge")
    assert attempts == 2


@pytest.mark.asyncio
async def test_multi_speaker_script_is_voiced_per_line(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    voiced: list[tuple[str | None, int]] = []
    joined: list[list[Path]] = []

    async def fake_line(self, line, _style, destination: Path, speaker_slot: int = 0) -> str:
        voiced.append((line.speaker, speaker_slot))
        destination.write_bytes(b"part")
        return "elevenlabs"

    def fake_concat(parts: list[Path], destination: Path) -> None:
        joined.append(parts)
        destination.write_bytes(b"joined")

    monkeypatch.setattr(TTSService, "synthesize_line", fake_line)
    monkeypatch.setattr(TTSService, "_concat_with_gaps", staticmethod(fake_concat))
    output = tmp_path / "voice.mp3"

    await TTSService().generate_voiceover(
        "Sincap: Bugün bu kelebek benim!\nTavşan: Ne yapıyorsunuz siz?!", VoiceStyle.ENERGETIC, output
    )

    assert voiced == [("Sincap", 0), ("Tavşan", 1)]
    assert output.read_bytes() == b"joined"
    assert len(joined[0]) == 2
    assert not any(part.exists() for part in joined[0])


def test_character_voices_differ_from_the_style_voice() -> None:
    for style in VoiceStyle:
        voices = {elevenlabs_voice(style, slot) for slot in range(4)}
        assert len(voices) == 4


def test_known_gender_picks_a_matching_voice() -> None:
    from backend.services.tts_service import ELEVENLABS_FEMALE_VOICES, edge_voice
    from backend.services.voice_script import speaker_gender

    assert speaker_gender("Kadın Temsilci") == "female"
    assert speaker_gender("Damat") == "male"
    assert speaker_gender("Sincap") is None
    for style in VoiceStyle:
        for slot in range(4):
            assert elevenlabs_voice(style, slot, "female") in ELEVENLABS_FEMALE_VOICES
            assert elevenlabs_voice(style, slot, "male") not in ELEVENLABS_FEMALE_VOICES
            assert edge_voice(style, slot, "female").voice == "tr-TR-EmelNeural"
        assert elevenlabs_voice(style, 0, "male") != elevenlabs_voice(style, 1, "male")


def test_two_speakers_of_one_gender_get_different_backup_voices() -> None:
    from backend.services.tts_service import edge_voice
    from backend.services.voice_script import speaker_gender

    assert speaker_gender("Thom") == "male"
    for style in VoiceStyle:
        first, second = edge_voice(style, 0, "male"), edge_voice(style, 1, "male")
        assert first.voice == second.voice == "tr-TR-AhmetNeural"
        assert first != second
        # A man and a woman are still told apart by voice, whatever their order.
        assert edge_voice(style, 0, "female").voice != edge_voice(style, 1, "male").voice
