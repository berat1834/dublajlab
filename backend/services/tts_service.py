from __future__ import annotations

import asyncio
import logging
import os
import subprocess
import time
from contextvars import ContextVar
from dataclasses import dataclass
from pathlib import Path

import edge_tts
import httpx
from gtts import gTTS

from backend.config import FFMPEG_BINARY
from backend.models import VoiceStyle
from backend.services.voice_budget import voice_budget
from backend.services.voice_script import ScriptLine, assign_speaker_slots, parse_script, speaker_gender


logger = logging.getLogger(__name__)
# ElevenLabs failures in the current job. Skipping ElevenLabs because the
# monthly budget is spent is not a failure, so it does not count here.
_elevenlabs_failures: ContextVar[int] = ContextVar("elevenlabs_failures", default=0)


def elevenlabs_failure_count() -> int:
    return _elevenlabs_failures.get()


def note_elevenlabs_failure() -> None:
    _elevenlabs_failures.set(_elevenlabs_failures.get() + 1)


@dataclass(frozen=True)
class VoiceConfig:
    voice: str
    rate: str = "+0%"
    pitch: str = "+0Hz"
    volume: str = "+0%"


VOICE_CONFIGS: dict[VoiceStyle, VoiceConfig] = {
    VoiceStyle.ANNOUNCER: VoiceConfig("tr-TR-AhmetNeural", rate="-3%", pitch="-2Hz"),
    VoiceStyle.ROBOT: VoiceConfig("tr-TR-AhmetNeural", rate="-12%", pitch="-18Hz"),
    VoiceStyle.DRAMATIC: VoiceConfig("tr-TR-AhmetNeural", rate="-18%", pitch="-8Hz"),
    VoiceStyle.DOCUMENTARY: VoiceConfig("tr-TR-EmelNeural", rate="-10%", pitch="-4Hz"),
    VoiceStyle.ENERGETIC: VoiceConfig("tr-TR-EmelNeural", rate="+18%", pitch="+6Hz"),
}
_EDGE_OTHER_VOICE = {"tr-TR-AhmetNeural": "tr-TR-EmelNeural", "tr-TR-EmelNeural": "tr-TR-AhmetNeural"}

# ElevenLabs default (premade) voices. They are multilingual, so with
# eleven_v4 and eleven_v3 they speak Turkish. Slot 0 of a script uses the selected style's
# voice; further speakers take voices from ELEVENLABS_CHARACTER_VOICES.
ELEVENLABS_STYLE_VOICES: dict[VoiceStyle, str] = {
    VoiceStyle.ANNOUNCER: "nPczCjzI2devNBz1zQrb",  # Brian
    VoiceStyle.ROBOT: "N2lVS1w4EtoT3dr4eOWO",  # Callum, plus ROBOT_FILTER
    VoiceStyle.DRAMATIC: "onwK4e9ZLuTAKqWW03F9",  # Daniel
    VoiceStyle.DOCUMENTARY: "Xb7hH8MSUJpSbSDYk0k2",  # Alice
    VoiceStyle.ENERGETIC: "cgSgspJ2msm6clMCkdW9",  # Jessica
}
ELEVENLABS_CHARACTER_VOICES: tuple[str, ...] = (
    "IKne3meq5aSn9XLyUdCD",  # Charlie
    "FGY2WhTYpPnrIDTdsKH5",  # Laura
    "TX3LPaxmHKxFdv7VOQHJ",  # Liam
    "pFZP5JQG7iQjIQuC4Bku",  # Lily
    "JBFqnCBsd6RMkjVDRZzb",  # George
    "bIHbv24MWmeRgasZH58o",  # Will
)
ELEVENLABS_FEMALE_VOICES = frozenset({
    "Xb7hH8MSUJpSbSDYk0k2",  # Alice
    "cgSgspJ2msm6clMCkdW9",  # Jessica
    "FGY2WhTYpPnrIDTdsKH5",  # Laura
    "pFZP5JQG7iQjIQuC4Bku",  # Lily
})
ELEVENLABS_API_URL = "https://api.elevenlabs.io/v1/text-to-speech"
ROBOT_FILTER = "aecho=0.8:0.88:6:0.4,flanger=delay=1:depth=3:speed=6"
EDGE_RETRY_AFTER_SECONDS = 300
# The second speaker of a pair talks a little higher, so the backup voices differ.
EDGE_SECOND_SPEAKER_PITCH_HZ = 14
SCRIPT_LINE_GAP_SECONDS = 0.3

# gTTS provides a Turkish fallback when the unofficial Edge speech websocket
# is unavailable. The filters keep the presets audibly distinct without ever
# accepting arbitrary FFmpeg input from a request.
FALLBACK_AUDIO_FILTERS: dict[VoiceStyle, str] = {
    VoiceStyle.ANNOUNCER: "atempo=1.02,equalizer=f=180:t=q:w=1:g=2",
    VoiceStyle.ROBOT: "atempo=0.90,aecho=0.8:0.7:30:0.18",
    VoiceStyle.DRAMATIC: "atempo=0.86,volume=1.08",
    VoiceStyle.DOCUMENTARY: "atempo=0.92,highpass=f=75,lowpass=f=9000",
    VoiceStyle.ENERGETIC: "atempo=1.18,volume=1.08",
}


def elevenlabs_api_key() -> str:
    return os.getenv("ELEVENLABS_API_KEY", "").strip()


ELEVENLABS_FALLBACK_MODEL = "eleven_v3"


def elevenlabs_model_id() -> str:
    # v4 follows emotion tags more closely than v3.
    return os.getenv("ELEVENLABS_MODEL_ID", "").strip() or "eleven_v4"


def elevenlabs_stability(model_id: str, intense: bool = False) -> float:
    try:
        value = min(max(float(os.getenv("ELEVENLABS_STABILITY", "0.5")), 0.0), 1.0)
    except ValueError:
        value = 0.5
    if intense:
        # Lower values give a broader emotional range. v3 only has the steps 0, 0.5 and 1.
        return 0.0 if model_id == "eleven_v3" else min(value, 0.25)
    return value


def elevenlabs_voice(voice_style: VoiceStyle, speaker_slot: int, gender: str | None = None) -> str:
    """Voice of a speaker. A known gender picks from the matching voices only."""

    def fits(voice: str) -> bool:
        return gender is None or (voice in ELEVENLABS_FEMALE_VOICES) == (gender == "female")

    base = ELEVENLABS_STYLE_VOICES[voice_style]
    if speaker_slot <= 0 and fits(base):
        return base
    pool = [voice for voice in ELEVENLABS_CHARACTER_VOICES if voice != base and fits(voice)]
    return pool[(speaker_slot - 1) % len(pool)]


def _shift_hz(pitch: str, delta: int) -> str:
    return f"{int(pitch.removesuffix('Hz')) + delta:+d}Hz"


def edge_voice(voice_style: VoiceStyle, speaker_slot: int, gender: str | None = None) -> VoiceConfig:
    config = VOICE_CONFIGS[voice_style]
    is_female = config.voice == "tr-TR-EmelNeural"
    # Edge has one Turkish voice per gender; without a known gender, speakers alternate.
    if (is_female != (gender == "female")) if gender else speaker_slot % 2 == 1:
        config = VoiceConfig(_EDGE_OTHER_VOICE[config.voice], config.rate, config.pitch, config.volume)
    if speaker_slot % 2 == 1:
        # Two men (Kayınpeder, Damat) would otherwise share one identical voice.
        config = VoiceConfig(config.voice, config.rate, _shift_hz(config.pitch, EDGE_SECOND_SPEAKER_PITCH_HZ), config.volume)
    return config


class TTSService:
    def __init__(self) -> None:
        self._edge_retry_at = 0.0
        self._edge_probe_lock = asyncio.Lock()
        self._providers: dict[str, str] = {}
        self._rejected_models: set[str] = set()
        self.last_elevenlabs_model: str | None = None

    def provider_of(self, path: Path) -> str | None:
        """Provider that produced `path` in this process ("elevenlabs", "edge" or "gtts")."""
        return self._providers.get(str(path))

    async def generate_voiceover(
        self,
        text: str,
        voice_style: VoiceStyle,
        output_audio_path: Path,
    ) -> Path:
        """Voice a whole script. Lines written as "Ad: metin" get one voice per speaker."""

        lines = parse_script(text) or [ScriptLine(speaker=None, body=text.strip())]
        if len(lines) == 1:
            await self.synthesize_line(lines[0], voice_style, output_audio_path, speaker_slot=0)
            return output_audio_path

        slots = assign_speaker_slots(lines)
        part_paths = [
            output_audio_path.with_name(f"{output_audio_path.stem}-part{index}.mp3")
            for index in range(len(lines))
        ]
        try:
            providers = [
                await self.synthesize_line(line, voice_style, part_path, speaker_slot=slot)
                for line, slot, part_path in zip(lines, slots, part_paths)
            ]
            await asyncio.to_thread(self._concat_with_gaps, part_paths, output_audio_path)
            self._providers[str(output_audio_path)] = "gtts" if "gtts" in providers else providers[0]
        finally:
            for part_path in part_paths:
                part_path.unlink(missing_ok=True)
                self._providers.pop(str(part_path), None)
        return output_audio_path

    async def synthesize_line(
        self,
        line: ScriptLine,
        voice_style: VoiceStyle,
        output_audio_path: Path,
        speaker_slot: int = 0,
    ) -> str:
        """Voice one line; returns the provider used. Order: ElevenLabs, Edge, gTTS."""

        characters = len(line.expressive_text)
        if elevenlabs_api_key() and await voice_budget.allows(characters):
            try:
                await self._generate_elevenlabs(line, voice_style, speaker_slot, output_audio_path)
                await voice_budget.add(characters)
                return self._remember(output_audio_path, "elevenlabs")
            except Exception as error:
                output_audio_path.unlink(missing_ok=True)
                note_elevenlabs_failure()
                logger.warning("ElevenLabs TTS failed; trying Edge: %s", error)

        spoken = line.spoken_text or line.body
        if time.monotonic() >= self._edge_retry_at:
            async with self._edge_probe_lock:
                if time.monotonic() >= self._edge_retry_at:
                    config = edge_voice(voice_style, speaker_slot, speaker_gender(line.speaker))
                    try:
                        communicator = edge_tts.Communicate(
                            text=spoken,
                            voice=config.voice,
                            rate=config.rate,
                            pitch=config.pitch,
                            volume=config.volume,
                        )
                        await communicator.save(str(output_audio_path))
                        if (
                            not output_audio_path.is_file()
                            or output_audio_path.stat().st_size == 0
                        ):
                            raise RuntimeError("Edge TTS returned an empty audio file.")
                        return self._remember(output_audio_path, "edge")
                    except Exception as edge_error:
                        # Retry Edge later instead of never again: one dropped
                        # websocket used to switch the server to gTTS until restart.
                        self._edge_retry_at = time.monotonic() + EDGE_RETRY_AFTER_SECONDS
                        output_audio_path.unlink(missing_ok=True)
                        logger.warning(
                            "Edge TTS failed; using Turkish fallback: %s",
                            edge_error,
                        )

        try:
            await asyncio.to_thread(
                self._generate_fallback,
                spoken,
                voice_style,
                output_audio_path,
            )
        except Exception as exc:
            output_audio_path.unlink(missing_ok=True)
            raise RuntimeError(
                "Ses üretilemedi. Biraz sonra tekrar dene."
            ) from exc
        return self._remember(output_audio_path, "gtts")

    def _remember(self, path: Path, provider: str) -> str:
        self._providers[str(path)] = provider
        if len(self._providers) > 500:
            self._providers.pop(next(iter(self._providers)))
        return provider

    async def _generate_elevenlabs(
        self,
        line: ScriptLine,
        voice_style: VoiceStyle,
        speaker_slot: int,
        output_audio_path: Path,
    ) -> None:
        voice_id = elevenlabs_voice(voice_style, speaker_slot, speaker_gender(line.speaker))
        model_ids = [
            model_id
            for model_id in dict.fromkeys((elevenlabs_model_id(), ELEVENLABS_FALLBACK_MODEL))
            if model_id not in self._rejected_models
        ] or [ELEVENLABS_FALLBACK_MODEL]
        async with httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=10.0)) as client:
            for model_id in model_ids:
                response = await client.post(
                    f"{ELEVENLABS_API_URL}/{voice_id}",
                    params={"output_format": "mp3_44100_128"},
                    headers={"xi-api-key": elevenlabs_api_key(), "Accept": "audio/mpeg"},
                    json={
                        "text": line.expressive_text,
                        "model_id": model_id,
                        "voice_settings": {"stability": elevenlabs_stability(model_id, line.is_intense)},
                    },
                )
                if response.status_code not in {400, 403, 404, 422} or model_id == model_ids[-1]:
                    break
                # The account or endpoint does not accept this model: use the next one until restart.
                self._rejected_models.add(model_id)
                logger.warning(
                    "ElevenLabs rejected %s (HTTP %s: %s); using %s.",
                    model_id, response.status_code, response.text[:200], ELEVENLABS_FALLBACK_MODEL,
                )
        if response.status_code != 200 or not response.content:
            # The body names the reason (invalid key, quota_exceeded, ...); keys are never in it.
            raise RuntimeError(f"ElevenLabs HTTP {response.status_code}: {response.text[:200]}")
        self.last_elevenlabs_model = model_id
        if voice_style is VoiceStyle.ROBOT:
            raw_path = output_audio_path.with_name(f"{output_audio_path.stem}-raw.mp3")
            raw_path.write_bytes(response.content)
            try:
                await asyncio.to_thread(self._apply_filter, raw_path, ROBOT_FILTER, output_audio_path)
            finally:
                raw_path.unlink(missing_ok=True)
        else:
            output_audio_path.write_bytes(response.content)

    @staticmethod
    def _apply_filter(source_path: Path, audio_filter: str, output_audio_path: Path) -> None:
        result = subprocess.run(
            [FFMPEG_BINARY, "-y", "-i", str(source_path), "-af", audio_filter,
             "-codec:a", "libmp3lame", "-q:a", "3", str(output_audio_path)],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        if result.returncode != 0 or not output_audio_path.is_file() or output_audio_path.stat().st_size == 0:
            raise RuntimeError(result.stderr.strip() or "FFmpeg audio filter failed.")

    @staticmethod
    def _concat_with_gaps(part_paths: list[Path], output_audio_path: Path) -> None:
        command = [FFMPEG_BINARY, "-y"]
        for part_path in part_paths:
            command.extend(["-i", str(part_path)])
        chains = [
            f"[{index}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=mono,"
            f"apad=pad_dur={SCRIPT_LINE_GAP_SECONDS}[p{index}]"
            for index in range(len(part_paths))
        ]
        joined = "".join(f"[p{index}]" for index in range(len(part_paths)))
        chains.append(f"{joined}concat=n={len(part_paths)}:v=0:a=1[aout]")
        command.extend(["-filter_complex", ";".join(chains), "-map", "[aout]",
                        "-codec:a", "libmp3lame", "-q:a", "3", str(output_audio_path)])
        result = subprocess.run(command, capture_output=True, text=True, timeout=60, check=False)
        if result.returncode != 0 or not output_audio_path.is_file() or output_audio_path.stat().st_size == 0:
            raise RuntimeError(result.stderr.strip() or "FFmpeg could not join the voice lines.")

    @staticmethod
    def _generate_fallback(
        text: str,
        voice_style: VoiceStyle,
        output_audio_path: Path,
    ) -> None:
        source_path = output_audio_path.with_name(
            f"{output_audio_path.stem}-gtts-source.mp3"
        )
        source_path.unlink(missing_ok=True)
        try:
            # Without a timeout a stuck request would hold the export slot forever.
            gTTS(text=text, lang="tr", timeout=15).save(str(source_path))
            result = subprocess.run(
                [
                    FFMPEG_BINARY,
                    "-y",
                    "-i",
                    str(source_path),
                    "-af",
                    FALLBACK_AUDIO_FILTERS[voice_style],
                    "-codec:a",
                    "libmp3lame",
                    "-q:a",
                    "4",
                    str(output_audio_path),
                ],
                capture_output=True,
                text=True,
                timeout=30,
                check=False,
            )
            if result.returncode != 0 or not output_audio_path.is_file():
                raise RuntimeError(
                    result.stderr.strip() or "FFmpeg audio processing failed."
                )
            if output_audio_path.stat().st_size == 0:
                raise RuntimeError("Fallback TTS returned an empty audio file.")
        finally:
            source_path.unlink(missing_ok=True)
