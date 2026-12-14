from __future__ import annotations

from copy import deepcopy

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from backend.main import app
from backend.models import VideoTemplate


client = TestClient(app)


def valid_template_data() -> dict:
    return {
        "id": "test-sahnesi",
        "title": "Test Sahnesi",
        "category": "Komedi",
        "description": "Template validasyonu için güvenli metadata.",
        "duration_seconds": 6.0,
        "video_url": None,
        "license": "CC0-1.0",
        "source": "Yerel test verisi",
        "lines": [
            {"id": "line-1", "start": 0.0, "end": 2.0, "text": "Birinci"},
            {"id": "line-2", "start": 2.5, "end": 5.5, "text": "İkinci"},
        ],
    }


def test_template_list_endpoint() -> None:
    response = client.get("/api/templates")

    assert response.status_code == 200
    payload = response.json()
    assert len(payload) >= 1
    assert payload[0]["license"]
    assert payload[0]["source"]
    assert all(item["video_url"] for item in payload)
    assert 1 <= len(payload[0]["lines"]) <= 20


def test_template_detail_endpoint() -> None:
    response = client.get("/api/templates/tos-kopruda-ayrilik")

    assert response.status_code == 200
    assert response.json()["id"] == "tos-kopruda-ayrilik"
    assert response.json()["video_url"] == "/templates/tos-kopruda-ayrilik.mp4"
    assert response.json()["is_demo"] is False


def test_missing_template_returns_turkish_404() -> None:
    response = client.get("/api/templates/bilinmeyen-sahne")

    assert response.status_code == 404
    assert response.json()["detail"] == "Hazır sahne bulunamadı."


@pytest.mark.parametrize(
    "mutate",
    [
        lambda data: data["lines"][0].update(start=-0.1),
        lambda data: data["lines"][0].update(end=0.0),
        lambda data: data["lines"][0].update(end=6.5),
        lambda data: data.update(lines=[]),
        lambda data: data.update(lines=[
            {"id": f"line-{index}", "start": 0.0, "end": 1.0, "text": "Replik"}
            for index in range(21)
        ]),
        lambda data: data["lines"][1].update(id="line-1"),
        lambda data: data.update(license="   "),
        lambda data: data.update(source="   "),
    ],
    ids=[
        "negative-start",
        "end-before-start",
        "end-after-duration",
        "no-lines",
        "too-many-lines",
        "duplicate-line-id",
        "blank-license",
        "blank-source",
    ],
)
def test_invalid_template_metadata_is_rejected(mutate) -> None:
    data = deepcopy(valid_template_data())
    mutate(data)

    with pytest.raises(ValidationError):
        VideoTemplate.model_validate(data)


def test_every_template_has_its_video_and_speakable_lines() -> None:
    """Her sahnenin videosu web'de durur; replikler aralığına doğal hızla sığar (QA 25)."""
    import re
    from pathlib import Path

    public_dir = Path(__file__).resolve().parents[2] / "frontend" / "public"
    for template in client.get("/api/templates").json():
        video = public_dir / template["video_url"].lstrip("/")
        assert video.is_file(), f"{template['id']} videosu eksik: {video}"
        assert "CC BY" in template["license"] or "CC0" in template["license"]
        for line in template["lines"]:
            assert line["end"] <= template["duration_seconds"] + 0.05
            letters = len(re.findall(r"[A-Za-zÇĞİÖŞÜçğıöşü0-9]", line["text"]))
            assert letters / (line["end"] - line["start"]) <= 11, line


def test_scene_ai_texts_only_add_name_mood_and_emphasis() -> None:
    import re

    from backend.services.voice_script import TURKISH_TAGS, parse_line

    def words(text: str) -> list[str]:
        return re.findall(r"\w+", text)

    for template in client.get("/api/templates").json():
        speakers = set()
        for line in template["lines"]:
            if not line["ai_text"]:
                continue
            parsed = parse_line(line["ai_text"])
            speakers.add(parsed.speaker)
            assert words(parsed.spoken_text) == words(line["text"]), line
            assert all(tag in TURKISH_TAGS for tag in re.findall(r"\[(.+?)\]", line["ai_text"])), line
        if speakers:
            assert len(speakers) == template["character_count"], template["id"]


def test_untouched_scene_gets_names_and_an_edited_one_does_not() -> None:
    from backend.models import DubbingLine
    from backend.services.template_service import TemplateService, with_scene_voices

    template = TemplateService().get_template("kmd-kayinpeder")
    lines = [DubbingLine(id=line.id, start=line.start, end=line.end, text=line.text) for line in template.lines]

    assert with_scene_voices(template, lines)[1].text == "[panikleyerek] Damat: Kızınızın arkadaşıyım efendim."
    edited = [lines[0].model_copy(update={"text": "Selam!"}), *lines[1:]]
    assert with_scene_voices(template, edited) == edited
