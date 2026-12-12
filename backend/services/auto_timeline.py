"""Suggest start/end times for dubbing lines ("Otomatik yerleştir").

Two strategies, best first:
1. speech: the original audio is transcribed with word timestamps (ElevenLabs
   Scribe). Words are grouped into utterances and the lines are laid on the
   utterances in order. Memes usually have speech exactly where the new lines go.
2. estimate: no speech found (music, animation) or no transcription available.
   Each line gets a duration from its length (Turkish speech ≈ 14 chars/s) and
   the lines are spread evenly over the video.
"""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from pathlib import Path

import httpx

from backend.services.voice_script import parse_line


logger = logging.getLogger(__name__)

CHARS_PER_SECOND = 14.0
MIN_LINE_SECONDS = 0.8
MAX_LINE_SECONDS = 8.0
UTTERANCE_GAP_SECONDS = 0.6
MIN_SPLIT_SECONDS = 1.0
LINE_PADDING_SECONDS = 0.05
ELEVENLABS_STT_URL = "https://api.elevenlabs.io/v1/speech-to-text"


@dataclass(frozen=True)
class SpeechWord:
    start: float
    end: float
    speaker: str | None = None


@dataclass(frozen=True)
class Utterance:
    start: float
    end: float
    speaker: str | None = None

    @property
    def length(self) -> float:
        return self.end - self.start


Slot = tuple[float, float]


def _round(value: float) -> float:
    return round(value, 2)


def estimate_seconds(text: str) -> float:
    """Spoken length of a line, without "Ad:" prefix and [tags]."""
    spoken = parse_line(text).spoken_text
    return min(max(len(spoken) / CHARS_PER_SECOND + 0.3, MIN_LINE_SECONDS), MAX_LINE_SECONDS)


def place_by_estimate(texts: list[str], duration: float) -> list[Slot]:
    """Spread the lines evenly over the video, each as long as it takes to say."""
    if not texts or duration <= 0:
        return []
    lengths = [estimate_seconds(text) for text in texts]
    total = sum(lengths)
    if total > duration * 0.9:
        # Too much text for the clip: shrink every line, keep tiny gaps.
        gap = min(0.1, duration * 0.05 / (len(texts) + 1))
        scale = (duration - gap * (len(texts) + 1)) / total
        lengths = [length * scale for length in lengths]
    else:
        gap = (duration - total) / (len(texts) + 1)
    slots: list[Slot] = []
    cursor = gap
    for length in lengths:
        start, end = cursor, min(cursor + length, duration)
        slots.append((_round(start), _round(end)))
        cursor = end + gap
    return slots


def group_utterances(words: list[SpeechWord], max_gap: float = UTTERANCE_GAP_SECONDS) -> list[Utterance]:
    """Join words into utterances; a pause longer than `max_gap` or a new speaker starts a new one."""
    utterances: list[Utterance] = []
    for word in sorted(words, key=lambda item: item.start):
        if word.end <= word.start:
            continue
        last = utterances[-1] if utterances else None
        if last and word.start - last.end <= max_gap and word.speaker == last.speaker:
            utterances[-1] = Utterance(last.start, max(last.end, word.end), last.speaker)
        else:
            utterances.append(Utterance(word.start, word.end, word.speaker))
    return utterances


def _fit_count(utterances: list[Utterance], count: int) -> list[Utterance]:
    items = list(utterances)
    while len(items) > count:
        # Merge the two neighbours with the shortest pause between them.
        index = min(range(len(items) - 1), key=lambda i: items[i + 1].start - items[i].end)
        merged = Utterance(items[index].start, items[index + 1].end, items[index].speaker)
        items[index:index + 2] = [merged]
    while len(items) < count:
        index = max(range(len(items)), key=lambda i: items[i].length)
        longest = items[index]
        if longest.length < MIN_SPLIT_SECONDS * 2:
            break
        middle = (longest.start + longest.end) / 2
        items[index:index + 1] = [
            Utterance(longest.start, middle, longest.speaker),
            Utterance(middle, longest.end, longest.speaker),
        ]
    return items


def place_on_utterances(texts: list[str], utterances: list[Utterance], duration: float) -> list[Slot] | None:
    """Lay the lines on the speech in order. None when the speech cannot hold them."""
    usable = [u for u in utterances if u.start < duration]
    if not texts or not usable:
        return None
    fitted = _fit_count(usable, len(texts))
    if len(fitted) < len(texts):
        return None
    slots: list[Slot] = []
    for index, (text, utterance) in enumerate(zip(texts, fitted)):
        next_start = fitted[index + 1].start if index + 1 < len(fitted) else duration
        start = max(0.0, utterance.start)
        # Give a short utterance room for a longer line, up to the next utterance.
        wanted_end = max(utterance.end, start + estimate_seconds(text))
        end = min(wanted_end, next_start - LINE_PADDING_SECONDS, duration)
        if end <= start:
            end = min(utterance.end, duration)
        if end <= start:
            return None
        slots.append((_round(start), _round(end)))
    return slots


def stt_model_id() -> str:
    return os.getenv("ELEVENLABS_STT_MODEL_ID", "scribe_v1").strip() or "scribe_v1"


async def transcribe_words(audio_path: Path, api_key: str) -> list[SpeechWord]:
    """Word timestamps (and speakers) for an audio file from ElevenLabs Scribe."""
    async with httpx.AsyncClient(timeout=httpx.Timeout(90.0, connect=10.0)) as client:
        with audio_path.open("rb") as audio:
            response = await client.post(
                ELEVENLABS_STT_URL,
                headers={"xi-api-key": api_key},
                data={
                    "model_id": stt_model_id(),
                    "timestamps_granularity": "word",
                    "diarize": "true",
                    "tag_audio_events": "false",
                },
                files={"file": (audio_path.name, audio, "audio/mpeg")},
            )
    if response.status_code != 200:
        raise RuntimeError(f"ElevenLabs STT HTTP {response.status_code}: {response.text[:200]}")
    payload = response.json()
    words: list[SpeechWord] = []
    for item in payload.get("words", []):
        if item.get("type", "word") != "word":
            continue
        try:
            words.append(SpeechWord(float(item["start"]), float(item["end"]), item.get("speaker_id")))
        except (KeyError, TypeError, ValueError):
            continue
    return words
