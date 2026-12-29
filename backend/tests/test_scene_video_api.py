"""Ready-made scenes: the server uses its own copy, so the browser does not upload the video."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.routers import video as video_router
from backend.services import template_service
from backend.services.ffmpeg_service import MediaProcessingError, VideoInfo


client = TestClient(app)
SCENE_URL = "/api/video/from-scene/kmd-zam-gorusmesi"


@pytest.fixture(autouse=True)
def guests_allowed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PUBLIC_DEMO_MODE", "true")
    monkeypatch.setattr(video_router.ffmpeg_service, "ensure_available", lambda: None)
    monkeypatch.setattr(
        video_router.ffmpeg_service,
        "probe",
        lambda _path: VideoInfo(duration_seconds=13.625, has_audio=False),
    )


def test_every_scene_has_a_video_on_the_server() -> None:
    for template in template_service.TemplateService().list_templates():
        assert template_service.scene_video_path(template) is not None, template.id


def test_guest_starts_a_project_with_a_scene() -> None:
    response = client.post(SCENE_URL)

    assert response.status_code == 201
    body = response.json()
    assert body["original_filename"] == "kmd-zam-gorusmesi.mp4"
    stored = video_router.storage_service.get_video_path(body["video_id"])
    source = template_service.scene_video_dir() / "kmd-zam-gorusmesi.mp4"
    assert stored != source
    assert stored.read_bytes() == source.read_bytes()
    metadata = video_router.storage_service.get_video_metadata(body["video_id"])
    assert metadata["owner_user_id"] is None
    assert metadata["duration_seconds"] == 13.625


def test_each_project_gets_its_own_copy_and_owner(auth_headers_factory) -> None:
    headers = auth_headers_factory()
    first = client.post(SCENE_URL, headers=headers).json()["video_id"]
    second = client.post(SCENE_URL, headers=headers).json()["video_id"]

    assert first != second
    owners = {
        video_router.storage_service.get_video_metadata(video_id)["owner_user_id"]
        for video_id in (first, second)
    }
    assert len(owners) == 1 and None not in owners


@pytest.mark.parametrize("template_id", ["yok-boyle-sahne", "..%2F..%2Fconfig"])
def test_unknown_scene_is_not_found(template_id: str) -> None:
    assert client.post(f"/api/video/from-scene/{template_id}").status_code == 404


def test_missing_copy_is_not_found(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("SCENE_VIDEO_DIR", str(tmp_path))

    assert client.post(SCENE_URL).status_code == 404


def test_guests_need_the_public_demo(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PUBLIC_DEMO_MODE", "false")

    assert client.post(SCENE_URL).status_code == 401


def test_broken_scene_leaves_no_file_and_no_use(monkeypatch: pytest.MonkeyPatch) -> None:
    refunded: list[object] = []
    copied: list[Path] = []
    original_copy = video_router.storage_service.copy_scene_video

    def copy(source: Path):
        result = original_copy(source)
        copied.append(result[1])
        return result

    def broken(_path):
        raise MediaProcessingError("bozuk")

    async def refund(uses):
        refunded.extend(uses)

    monkeypatch.setattr(video_router.storage_service, "copy_scene_video", copy)
    monkeypatch.setattr(video_router.ffmpeg_service, "probe", broken)
    monkeypatch.setattr(video_router, "refund_uses", refund)

    assert client.post(SCENE_URL).status_code == 500
    assert len(copied) == 1 and not copied[0].exists()
    assert len(refunded) == 1


def test_scene_counts_towards_the_daily_upload_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[object] = []

    async def limit(_request, user):
        calls.append(user)
        return None

    monkeypatch.setattr(video_router, "enforce_upload_limit", limit)

    assert client.post(SCENE_URL).status_code == 201
    assert calls == [None]
