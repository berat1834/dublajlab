from __future__ import annotations

import json
import logging
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

from backend.config import FFMPEG_BINARY, FFPROBE_BINARY

logger = logging.getLogger(__name__)


# A TTS line longer than its timeline slot is sped up at most this much.
MAX_FIT_TEMPO = 1.35
# TTS audio starts with about 0.25 s and ends with up to 1 s of silence (Edge).
# Counting it as speech made lines start late and get sped up for nothing.
# -50 dB keeps whispered lines; a short pause is left at both ends.
TRIM_SILENCE_FILTER = (
    "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.03,"
    "areverse,"
    "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.08,"
    "areverse"
)
# Below this length a trimmed line is treated as a failed trim and left as it was.
MIN_TRIMMED_SECONDS = 0.2


@dataclass(frozen=True)
class VideoInfo:
    duration_seconds: float
    has_audio: bool


@dataclass(frozen=True)
class FFmpegStatus:
    available: bool
    message: str
    ffmpeg_path: str | None = None
    ffprobe_path: str | None = None
    version: str | None = None

    def as_dict(self) -> dict[str, str | bool | None]:
        return {
            "available": self.available,
            "message": self.message,
            "ffmpeg_path": self.ffmpeg_path,
            "ffprobe_path": self.ffprobe_path,
            "version": self.version,
        }


class MediaProcessingError(RuntimeError):
    pass


class FFmpegService:
    process_timeout_seconds = 180
    probe_timeout_seconds = 30

    def __init__(
        self,
        ffmpeg_binary: str = FFMPEG_BINARY,
        ffprobe_binary: str = FFPROBE_BINARY,
    ) -> None:
        self.ffmpeg_binary = ffmpeg_binary
        self.ffprobe_binary = ffprobe_binary

    def check_availability(self) -> FFmpegStatus:
        ffmpeg_path = shutil.which(self.ffmpeg_binary)
        ffprobe_path = shutil.which(self.ffprobe_binary)
        missing = []
        if not ffmpeg_path:
            missing.append("FFmpeg")
        if not ffprobe_path:
            missing.append("FFprobe")
        if missing:
            tools = " ve ".join(missing)
            return FFmpegStatus(
                available=False,
                message=(
                    f"{tools} bulunamadı. FFmpeg'i kurun, terminali yeniden açın ve "
                    "'ffmpeg -version' komutuyla PATH ayarını doğrulayın."
                ),
                ffmpeg_path=ffmpeg_path,
                ffprobe_path=ffprobe_path,
            )

        versions: dict[str, str | None] = {}
        for tool_name, tool_path in (("FFmpeg", ffmpeg_path), ("FFprobe", ffprobe_path)):
            try:
                result = subprocess.run(
                    [tool_path, "-version"],
                    check=True,
                    capture_output=True,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    timeout=10,
                )
            except (OSError, subprocess.CalledProcessError, subprocess.TimeoutExpired):
                return FFmpegStatus(
                    available=False,
                    message=(
                        f"{tool_name} bulundu ancak çalıştırılamadı. Kurulumu ve "
                        "dosya izinlerini kontrol edin."
                    ),
                    ffmpeg_path=ffmpeg_path,
                    ffprobe_path=ffprobe_path,
                )
            versions[tool_name] = (
                result.stdout.splitlines()[0].strip() if result.stdout else None
            )

        return FFmpegStatus(
            available=True,
            message="FFmpeg ve FFprobe kullanıma hazır.",
            ffmpeg_path=ffmpeg_path,
            ffprobe_path=ffprobe_path,
            version=versions["FFmpeg"],
        )

    def ensure_available(self) -> FFmpegStatus:
        availability = self.check_availability()
        if not availability.available:
            # The install hint is for us, not for the person making a dub.
            logger.error("Media tools unavailable: %s", availability.message)
            raise MediaProcessingError("Video şu an hazırlanamıyor. Biraz sonra tekrar dene.")
        return availability

    @staticmethod
    def _failure_detail(error: subprocess.CalledProcessError) -> str:
        if error.returncode < 0:
            return (
                "FFmpeg işlemi sunucu kaynak sınırı nedeniyle sonlandırıldı. "
                "Video çözünürlüğünü düşürüp tekrar deneyin."
            )

        diagnostic = (error.stderr or "").strip().splitlines()
        meaningful_markers = (
            "error",
            "failed",
            "invalid",
            "cannot",
            "could not",
            "no space left",
            "conversion failed",
        )
        for line in reversed(diagnostic):
            normalized = line.casefold()
            if any(marker in normalized for marker in meaningful_markers):
                return line.strip()
        return diagnostic[-1].strip() if diagnostic else "Bilinmeyen FFmpeg hatası"

    @staticmethod
    def _run(
        command: list[str],
        failure_message: str,
        timeout_seconds: int = 180,
        retry_hint: str = "Birkaç dakika sonra tekrar dene.",
    ) -> subprocess.CompletedProcess[str]:
        try:
            return subprocess.run(
                command,
                check=True,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=timeout_seconds,
            )
        except FileNotFoundError as exc:
            logger.error("FFmpeg binary not found")
            raise MediaProcessingError("Video şu an hazırlanamıyor. Biraz sonra tekrar dene.") from exc
        except subprocess.CalledProcessError as exc:
            detail = FFmpegService._failure_detail(exc)
            logger.error("FFmpeg failed (%s): %s", failure_message, detail)
            if exc.returncode < 0:
                # Killed for using too much memory or CPU: a smaller video helps.
                raise MediaProcessingError(
                    f"{failure_message} Video çok büyük olabilir; daha kısa ya da küçük bir videoyla tekrar dene."
                ) from exc
            raise MediaProcessingError(f"{failure_message} {retry_hint}") from exc
        except subprocess.TimeoutExpired as exc:
            raise MediaProcessingError(
                "Medya işlemi çok uzun sürdü. Daha kısa bir videoyla tekrar dene."
            ) from exc

    def probe(self, video_path: Path) -> VideoInfo:
        result = self._run(
            [
                self.ffprobe_binary,
                "-v",
                "error",
                "-show_entries",
                "format=duration:stream=codec_type",
                "-of",
                "json",
                str(video_path),
            ],
            "Video dosyası okunamadı ya da bozuk.",
            timeout_seconds=self.probe_timeout_seconds,
            # Retrying the same broken file never helps.
            retry_hint="Başka bir video seç.",
        )
        try:
            payload = json.loads(result.stdout)
            duration = float(payload["format"]["duration"])
            streams = payload.get("streams", [])
        except (KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
            raise MediaProcessingError("Yüklenen dosya geçerli bir video değil.") from exc

        has_video = any(stream.get("codec_type") == "video" for stream in streams)
        if not has_video:
            raise MediaProcessingError("Yüklenen dosya geçerli bir video değil.")

        if duration <= 0:
            raise MediaProcessingError("Video dosyası boş veya bozuk.")
        return VideoInfo(
            duration_seconds=duration,
            has_audio=any(stream.get("codec_type") == "audio" for stream in streams),
        )

    def audio_duration(self, audio_path: Path) -> float:
        result = self._run(
            [self.ffprobe_binary, "-v", "error", "-show_entries", "format=duration",
             "-of", "json", str(audio_path)],
            "Ses dosyası okunamadı.",
            timeout_seconds=self.probe_timeout_seconds,
        )
        try:
            return float(json.loads(result.stdout)["format"]["duration"])
        except (KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
            raise MediaProcessingError("Ses dosyası okunamadı.") from exc

    def extract_speech_audio(self, video_path: Path, output_path: Path, max_seconds: float = 120.0) -> Path:
        """Small mono MP3 of the video's sound, for speech-to-text."""
        self._run(
            [self.ffmpeg_binary, "-y", "-i", str(video_path), "-vn", "-ac", "1", "-ar", "16000",
             "-t", f"{max_seconds:.0f}", "-c:a", "libmp3lame", "-b:a", "48k", str(output_path)],
            "Videonun sesi analiz için hazırlanamadı.",
        )
        if not output_path.is_file() or output_path.stat().st_size == 0:
            raise MediaProcessingError("Videonun sesi analiz için hazırlanamadı.")
        return output_path

    def make_analysis_video(self, video_path: Path, output_path: Path, max_seconds: float = 120.0) -> Path:
        """Small 360p copy for video understanding (keeps a low-bitrate mono soundtrack)."""
        self._run(
            [self.ffmpeg_binary, "-y", "-i", str(video_path), "-t", f"{max_seconds:.0f}",
             "-vf", "scale=-2:360", "-r", "10", "-c:v", "libx264", "-preset", "veryfast", "-crf", "32",
             "-c:a", "aac", "-ac", "1", "-b:a", "32k", "-movflags", "+faststart", str(output_path)],
            "Video analiz için hazırlanamadı.",
        )
        if not output_path.is_file() or output_path.stat().st_size == 0:
            raise MediaProcessingError("Video analiz için hazırlanamadı.")
        return output_path

    def fit_audio(self, source_path: Path, max_seconds: float, output_path: Path) -> float:
        """Trim silence from both ends, then speed the line up (at most
        MAX_FIT_TEMPO) if it still does not fit `max_seconds`.

        Returns the resulting duration; the result is always a WAV file.
        What still does not fit after the speed-up is cut later by the mixer.
        """

        trimmed_path = output_path.with_name(f"{output_path.stem}-trim.wav")
        try:
            source, duration = source_path, self.audio_duration(source_path)
            try:
                self._run(
                    [self.ffmpeg_binary, "-y", "-i", str(source_path), "-af", TRIM_SILENCE_FILTER,
                     "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", str(trimmed_path)],
                    "AI sesindeki sessizlik kırpılamadı.",
                )
                trimmed_duration = self.audio_duration(trimmed_path)
                if trimmed_duration >= MIN_TRIMMED_SECONDS:
                    source, duration = trimmed_path, trimmed_duration
            except MediaProcessingError:
                pass  # The untrimmed line is still usable.
            tempo = 1.0
            if max_seconds > 0 and duration > max_seconds:
                tempo = min(duration / max_seconds, MAX_FIT_TEMPO)
            audio_filter = f"atempo={tempo:.4f}" if tempo > 1.0 else "anull"
            self._run(
                [self.ffmpeg_binary, "-y", "-i", str(source), "-af", audio_filter,
                 "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", str(output_path)],
                "AI sesi replik süresine sığdırılamadı.",
            )
        finally:
            trimmed_path.unlink(missing_ok=True)
        if not output_path.is_file() or output_path.stat().st_size == 0:
            raise MediaProcessingError("AI sesi replik süresine sığdırılamadı.")
        return duration / tempo

    @staticmethod
    def _filter_path(path: Path) -> str:
        normalized = path.resolve().as_posix()
        return normalized.replace("'", r"\'").replace(":", r"\:")

    def build_process_command(
        self,
        video_path: Path,
        audio_path: Path,
        subtitle_path: Path,
        output_path: Path,
        duration_seconds: float,
        mute_original_audio: bool,
        has_original_audio: bool,
        max_video_width: int = 1920,
        max_video_height: int = 1080,
        add_watermark: bool = False,
    ) -> list[str]:
        subtitle_filter = f"ass=filename='{self._filter_path(subtitle_path)}'"
        video_filter = (
            f"scale=w=min({max_video_width}\\,iw):h=min({max_video_height}\\,ih):"
            "force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1"
        )
        watermark_filter = (
            ",drawtext=text='DublajLab':fontcolor=white@0.5:fontsize=h/25:x=w-tw-15:y=h-th-15:shadowcolor=black@0.5:shadowx=1:shadowy=1"
        ) if add_watermark else ""
        if mute_original_audio or not has_original_audio:
            audio_filter = "[1:a]apad[aout]"
        else:
            audio_filter = (
                "[0:a]volume=0.22[original];"
                "[original][1:a]amix=inputs=2:duration=longest:dropout_transition=2,apad[aout]"
            )

        return [
            self.ffmpeg_binary,
            "-y",
            "-i",
            str(video_path),
            "-i",
            str(audio_path),
            "-filter_complex",
            f"[0:v]{video_filter}{watermark_filter},{subtitle_filter}[vout];{audio_filter}",
            "-map",
            "[vout]",
            "-map",
            "[aout]",
            "-t",
            f"{duration_seconds:.3f}",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-threads",
            "1",
            "-crf",
            "23",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            str(output_path),
        ]

    def process_video(
        self,
        video_path: Path,
        audio_path: Path,
        subtitle_path: Path,
        output_path: Path,
        duration_seconds: float,
        mute_original_audio: bool,
        has_original_audio: bool,
        max_video_width: int = 1920,
        max_video_height: int = 1080,
        add_watermark: bool = False,
    ) -> Path:
        command = self.build_process_command(
            video_path=video_path,
            audio_path=audio_path,
            subtitle_path=subtitle_path,
            output_path=output_path,
            duration_seconds=duration_seconds,
            mute_original_audio=mute_original_audio,
            has_original_audio=has_original_audio,
            max_video_width=max_video_width,
            max_video_height=max_video_height,
            add_watermark=add_watermark,
        )
        self._run(command, "Video işlenemedi.")
        if not output_path.is_file() or output_path.stat().st_size == 0:
            raise MediaProcessingError("Video çıktısı oluşturulamadı.")
        return output_path

    def build_recording_process_command(
        self,
        video_path: Path,
        recording_paths: list[Path],
        timeline: list[tuple[float, float]],
        subtitle_path: Path,
        output_path: Path,
        duration_seconds: float,
        mute_original_audio: bool,
        has_original_audio: bool,
        max_video_width: int = 1920,
        max_video_height: int = 1080,
        add_watermark: bool = False,
    ) -> list[str]:
        if recording_paths and len(recording_paths) != len(timeline):
            raise MediaProcessingError("Ses kayıtları repliklerle eşleşmiyor. Sayfayı yenileyip tekrar dene.")
        audio_timeline = timeline if recording_paths else []
        command = [self.ffmpeg_binary, "-y", "-i", str(video_path)]
        for recording_path in recording_paths:
            command.extend(["-i", str(recording_path)])

        video_filter = (
            f"scale=w=min({max_video_width}\\,iw):h=min({max_video_height}\\,ih):"
            "force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1"
        )
        watermark_filter = (
            ",drawtext=text='DublajLab':fontcolor=white@0.5:fontsize=h/25:x=w-tw-15:y=h-th-15:shadowcolor=black@0.5:shadowx=1:shadowy=1"
        ) if add_watermark else ""
        filters: list[str] = [
            f"[0:v]{video_filter}{watermark_filter},"
            f"ass=filename='{self._filter_path(subtitle_path)}'[vout]"
        ]
        if mute_original_audio or not has_original_audio:
            filters.append(
                "anullsrc=r=44100:cl=stereo,"
                f"atrim=duration={duration_seconds:.3f}[base]"
            )
        else:
            filters.append(
                "[0:a]aresample=44100,"
                "aformat=sample_fmts=fltp:channel_layouts=stereo,"
                "volume=0.20[base]"
            )

        voice_labels: list[str] = []
        for index, (start, end) in enumerate(audio_timeline, start=1):
            slot_duration = end - start
            label = f"voice{index}"
            voice_labels.append(f"[{label}]")
            filters.append(
                f"[{index}:a]aresample=44100,"
                "aformat=sample_fmts=fltp:channel_layouts=stereo,"
                f"atrim=0:{slot_duration:.3f},asetpts=PTS-STARTPTS,"
                f"apad=pad_dur={slot_duration:.3f},atrim=0:{slot_duration:.3f},"
                f"adelay={round(start * 1000)}:all=1[{label}]"
            )

        if voice_labels:
            mix_inputs = "[base]" + "".join(voice_labels)
            filters.append(
                f"{mix_inputs}amix=inputs={len(voice_labels) + 1}:"
                "duration=longest:normalize=0,alimiter=limit=0.95,"
                f"atrim=duration={duration_seconds:.3f}[aout]"
            )
        else:
            filters.append(f"[base]atrim=duration={duration_seconds:.3f}[aout]")
        command.extend(
            [
                "-filter_complex",
                ";".join(filters),
                "-map",
                "[vout]",
                "-map",
                "[aout]",
                "-t",
                f"{duration_seconds:.3f}",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-threads",
                "1",
                "-crf",
                "23",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-movflags",
                "+faststart",
                str(output_path),
            ]
        )
        return command

    def build_recording_audio_command(
        self,
        recording_paths: list[Path],
        timeline: list[tuple[float, float]],
        output_path: Path,
        duration_seconds: float,
    ) -> list[str]:
        command = [self.ffmpeg_binary, "-y"]
        for recording_path in recording_paths:
            command.extend(["-i", str(recording_path)])

        filters = [
            "anullsrc=r=44100:cl=stereo,"
            f"atrim=duration={duration_seconds:.3f}[base]"
        ]
        voice_labels: list[str] = []
        for index, (start, end) in enumerate(timeline):
            slot_duration = end - start
            label = f"voice{index + 1}"
            voice_labels.append(f"[{label}]")
            filters.append(
                f"[{index}:a]aresample=44100,"
                "aformat=sample_fmts=fltp:channel_layouts=stereo,"
                f"atrim=0:{slot_duration:.3f},asetpts=PTS-STARTPTS,"
                f"apad=pad_dur={slot_duration:.3f},atrim=0:{slot_duration:.3f},"
                f"adelay={round(start * 1000)}:all=1[{label}]"
            )

        filters.append(
            f"[base]{''.join(voice_labels)}amix=inputs={len(voice_labels) + 1}:"
            "duration=longest:normalize=0,alimiter=limit=0.95,"
            f"atrim=duration={duration_seconds:.3f}[aout]"
        )
        command.extend(
            [
                "-filter_complex",
                ";".join(filters),
                "-map",
                "[aout]",
                "-t",
                f"{duration_seconds:.3f}",
                "-c:a",
                "pcm_s16le",
                str(output_path),
            ]
        )
        return command

    def prepare_recording_audio(
        self,
        recording_paths: list[Path],
        timeline: list[tuple[float, float]],
        output_path: Path,
        duration_seconds: float,
    ) -> Path:
        command = self.build_recording_audio_command(
            recording_paths,
            timeline,
            output_path,
            duration_seconds,
        )
        self._run(command, "Dudak senkronizasyonu için ses kayıtları hazırlanamadı.")
        if not output_path.is_file() or output_path.stat().st_size == 0:
            raise MediaProcessingError("Dudak senkronizasyonu ses dosyası oluşturulamadı.")
        return output_path

    def process_recordings(
        self,
        video_path: Path,
        recording_paths: list[Path],
        timeline: list[tuple[float, float]],
        subtitle_path: Path,
        output_path: Path,
        duration_seconds: float,
        mute_original_audio: bool,
        has_original_audio: bool,
        max_video_width: int = 1920,
        max_video_height: int = 1080,
        add_watermark: bool = False,
    ) -> Path:
        command = self.build_recording_process_command(
            video_path,
            recording_paths,
            timeline,
            subtitle_path,
            output_path,
            duration_seconds,
            mute_original_audio,
            has_original_audio,
            max_video_width,
            max_video_height,
            add_watermark,
        )
        self._run(command, "Ses kayıtları videoya yerleştirilemedi.")
        if not output_path.is_file() or output_path.stat().st_size == 0:
            raise MediaProcessingError("Video çıktısı oluşturulamadı.")
        return output_path
