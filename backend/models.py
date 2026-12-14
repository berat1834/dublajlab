from __future__ import annotations

from enum import Enum

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from backend.services.timeline_validation import timeline_has_overlaps


AI_TIMELINE_MAX_CHARS = 1000


class VoiceStyle(str, Enum):
    ANNOUNCER = "announcer"
    ROBOT = "robot"
    DRAMATIC = "dramatic"
    DOCUMENTARY = "documentary"
    ENERGETIC = "energetic"


class JobStatus(str, Enum):
    QUEUED = "queued"
    PROCESSING = "processing"
    COMPLETED = "completed"
    FAILED = "failed"


class HealthResponse(BaseModel):
    status: str
    app: str
    version: str
    redis_configured: bool = False
    redis_connected: bool = False


class DemoPolicyResponse(BaseModel):
    enabled: bool
    max_file_size_mb: int
    max_video_duration_seconds: float
    max_recording_size_mb: int
    max_exports_per_ip_per_day: int
    media_ttl_hours: int
    files_are_temporary: bool = True
    lipsync_enabled: bool = False
    beta_access: bool = False
    """Free beta: clients offer AI voice to signed-in users and hide VIP and prices."""
    beta_daily_ai_limit: int = 3


class UploadResponse(BaseModel):
    video_id: str
    original_filename: str
    duration_seconds: float
    size_bytes: int
    preview_url: str


class ProcessRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    video_id: str = Field(min_length=1)
    text: str = Field(min_length=1, max_length=500)
    voice_style: VoiceStyle
    mute_original_audio: bool = True
    burn_subtitles: bool = True
    apply_lip_sync: bool = False
    template_id: str | None = Field(default=None, max_length=80, pattern=r"^[a-zA-Z0-9_-]+$")
    timeline: list[DubbingLine] | None = Field(default=None, max_length=20)
    """Optional: voice each line at its own start time instead of reading `text` from 0 s."""

    @field_validator("text")
    @classmethod
    def text_must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Dublaj metni boş bırakılamaz.")
        return value.strip()

    @model_validator(mode="after")
    def validate_ai_timeline(self) -> "ProcessRequest":
        if self.timeline is None:
            return self
        if not any(line.text for line in self.timeline):
            raise ValueError("Dublaj metni boş bırakılamaz.")
        if len({line.id for line in self.timeline}) != len(self.timeline):
            raise ValueError("Replik kimlikleri benzersiz olmalıdır.")
        if any(line.end <= line.start for line in self.timeline):
            raise ValueError("Replik bitişi başlangıcından sonra olmalıdır.")
        if timeline_has_overlaps(self.timeline):
            raise ValueError("Repliklerin zaman aralıkları çakışamaz.")
        if sum(len(line.text) for line in self.timeline) > AI_TIMELINE_MAX_CHARS:
            raise ValueError("AI dublaj metni en fazla 1000 karakter olabilir.")
        return self


class ProcessResponse(BaseModel):
    job_id: str
    status: str
    output_video_id: str
    download_url: str


class JobResponse(BaseModel):
    job_id: str
    status: JobStatus
    progress: int = Field(ge=0, le=100)
    message: str
    output_video_id: str | None = None
    download_url: str | None = None
    error: str | None = None
    backup_voice: bool = False
    """ElevenLabs was set up but at least one line got a flatter backup voice."""


class DubbingLine(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    id: str = Field(min_length=1, max_length=80, pattern=r"^[a-zA-Z0-9_-]+$")
    start: float = Field(ge=0)
    end: float = Field(gt=0)
    text: str = Field(default="", max_length=300)

    @field_validator("text")
    @classmethod
    def normalize_line_text(cls, value: str) -> str:
        return value.strip()


# ProcessRequest refers to DubbingLine, which is defined after it.
ProcessRequest.model_rebuild()


class AutoTimelineRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    video_id: str = Field(min_length=1)
    lines: list[str] = Field(min_length=1, max_length=20)

    @field_validator("lines")
    @classmethod
    def lines_must_have_text(cls, value: list[str]) -> list[str]:
        cleaned = [line.strip() for line in value]
        if any(not line for line in cleaned):
            raise ValueError("Otomatik yerleştirme için her replikte metin olmalıdır.")
        if any(len(line) > 300 for line in cleaned):
            raise ValueError("Bir replik en fazla 300 karakter olabilir.")
        return cleaned


class TimelineSlot(BaseModel):
    start: float
    end: float


class AutoTimelineResponse(BaseModel):
    method: str
    """"speech", "vision" (Gemini watched the clip) or "estimate" (spread by line length)."""
    slots: list[TimelineSlot]


class SubtitleProcessRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    video_id: str = Field(min_length=1)
    timeline: list[DubbingLine] = Field(min_length=1, max_length=20)
    mute_original_audio: bool = False
    template_id: str | None = Field(default=None, max_length=80, pattern=r"^[a-zA-Z0-9_-]+$")

    @model_validator(mode="after")
    def validate_subtitle_lines(self) -> "SubtitleProcessRequest":
        if any(not line.text for line in self.timeline):
            raise ValueError("Altyazı metni boş bırakılamaz.")
        if len({line.id for line in self.timeline}) != len(self.timeline):
            raise ValueError("Replik kimlikleri benzersiz olmalıdır.")
        if any(line.end <= line.start for line in self.timeline):
            raise ValueError("Replik bitişi başlangıcından sonra olmalıdır.")
        if timeline_has_overlaps(self.timeline):
            raise ValueError("Repliklerin zaman aralıkları çakışamaz.")
        return self


class TemplateLine(DubbingLine):
    ai_text: str | None = Field(default=None, max_length=300)
    """The same line for AI voice, with the character's name and mood: "[sinirli] Ad: metin"."""


class VideoTemplate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    id: str = Field(min_length=1, max_length=80, pattern=r"^[a-zA-Z0-9_-]+$")
    title: str = Field(min_length=1, max_length=120)
    category: str = Field(min_length=1, max_length=80)
    description: str = Field(min_length=1, max_length=500)
    duration_seconds: float = Field(gt=0, le=60)
    video_url: str | None = Field(default=None, max_length=500)
    license: str = Field(min_length=1, max_length=200)
    source: str = Field(min_length=1, max_length=500)
    is_demo: bool = Field(default=False)
    lines: list[TemplateLine] = Field(min_length=1, max_length=20)
    play_count: int | None = Field(default=None, ge=0)
    character_count: int | None = Field(default=None, ge=0)

    @field_validator("title", "category", "description", "license", "source")
    @classmethod
    def required_text_must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Template metin alanları boş bırakılamaz.")
        return value.strip()

    @field_validator("video_url")
    @classmethod
    def empty_video_url_is_none(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None

    @model_validator(mode="after")
    def validate_timeline(self) -> "VideoTemplate":
        if any(not line.text for line in self.lines):
            raise ValueError("Template replik metni boş bırakılamaz.")
        line_ids = [line.id for line in self.lines]
        if len(set(line_ids)) != len(line_ids):
            raise ValueError("Template replik kimlikleri benzersiz olmalıdır.")
        if any(line.end <= line.start for line in self.lines):
            raise ValueError("Template replik bitişi başlangıçtan sonra olmalıdır.")
        if any(line.end > self.duration_seconds for line in self.lines):
            raise ValueError("Template replikleri video süresini aşamaz.")
        if timeline_has_overlaps(self.lines):
            raise ValueError("Template repliklerinin zaman aralıkları çakışamaz.")
        return self
