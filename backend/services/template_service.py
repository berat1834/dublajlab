from __future__ import annotations

import json
import os
from pathlib import Path

from pydantic import TypeAdapter, ValidationError

from backend.models import DubbingLine, VideoTemplate


DEFAULT_TEMPLATE_DATA_FILE = (
    Path(__file__).resolve().parents[1] / "data" / "templates" / "templates.json"
)
# The Docker image carries its own copy of the scene videos; a checkout uses the web app's folder.
IMAGE_SCENE_VIDEO_DIR = Path("/app/scene-videos")
CHECKOUT_SCENE_VIDEO_DIR = (
    Path(__file__).resolve().parents[2] / "frontend" / "public" / "templates"
)
template_list_adapter = TypeAdapter(list[VideoTemplate])


def with_scene_voices(template: VideoTemplate, timeline: list[DubbingLine]) -> list[DubbingLine]:
    """Add the scene's character names and moods when the user left every line as it was.

    Clients that only know the plain text (older app versions) get one voice per
    character this way. An edited script is never touched.
    """

    ai_texts = {line.id: line.ai_text for line in template.lines}
    plain = {line.id: line.text for line in template.lines}
    if any(plain.get(line.id) != line.text for line in timeline):
        return timeline
    return [line.model_copy(update={"text": ai_texts[line.id] or line.text}) for line in timeline]


def scene_video_dir() -> Path:
    configured = os.getenv("SCENE_VIDEO_DIR", "").strip()
    if configured:
        return Path(configured)
    return IMAGE_SCENE_VIDEO_DIR if IMAGE_SCENE_VIDEO_DIR.is_dir() else CHECKOUT_SCENE_VIDEO_DIR


def scene_video_path(template: VideoTemplate) -> Path | None:
    """The server's own copy of a scene's video, or None when it has none."""

    if not (template.video_url or "").startswith("/templates/"):
        return None
    path = scene_video_dir() / Path(template.video_url).name
    return path if path.is_file() else None


class TemplateCatalogError(RuntimeError):
    """Raised when the local template catalog cannot be parsed or validated."""


class TemplateService:
    def __init__(self, data_file: Path = DEFAULT_TEMPLATE_DATA_FILE) -> None:
        self.data_file = data_file

    def list_templates(self) -> list[VideoTemplate]:
        try:
            raw_data = json.loads(self.data_file.read_text(encoding="utf-8"))
            return template_list_adapter.validate_python(raw_data)
        except (OSError, json.JSONDecodeError, ValidationError) as exc:
            raise TemplateCatalogError(
                "Hazır sahne kataloğu okunamadı veya metadata geçersiz."
            ) from exc

    def get_template(self, template_id: str) -> VideoTemplate | None:
        return next(
            (item for item in self.list_templates() if item.id == template_id),
            None,
        )
