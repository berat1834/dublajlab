"""Herkese açık uç noktaların kötüye kullanım sınırları ve sayfalaması (QA 9, 10, 11, 14)."""

import asyncio
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from backend import auth
from backend.main import app
from backend.models_db import DubbingExport, DubbingLike, DubbingProject, User
import backend.routers.public_router as public_router
from backend.services.rate_limit_service import export_rate_limiter

client = TestClient(app)


@pytest.fixture(autouse=True)
def clean_counters():
    asyncio.run(export_rate_limiter.reset())
    yield
    asyncio.run(export_rate_limiter.reset())


@pytest.fixture()
def public_media(monkeypatch):
    class Storage:
        def get_output_metadata(self, *_args):
            return {"stored_filename": "mock.mp4"}

    provider = MagicMock()
    provider.provider_name = "s3"
    provider.file_exists.return_value = True
    provider.get_public_url.return_value = "https://media.example.com/mock.mp4"
    monkeypatch.setattr(public_router, "storage", Storage())
    monkeypatch.setattr(public_router, "get_storage_provider", lambda: provider)


def _user(db_session, name: str = "Owner") -> User:
    user = User(email=f"{uuid4().hex[:8]}@dublajlab.com", password_hash="x", display_name=name)
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


def _public_dub(db_session, owner: User, title: str = "Public") -> DubbingProject:
    project = DubbingProject(
        user_id=owner.id, source_type="upload", title=title, status="completed", visibility="public"
    )
    db_session.add(project)
    db_session.commit()
    db_session.add(DubbingExport(project_id=project.id, output_video_id=str(uuid4()), download_url="/x"))
    db_session.commit()
    return project


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {auth.create_access_token({'sub': user.id})}"}


def test_view_is_counted_once_per_viewer_per_day(db_session, public_media):
    project = _public_dub(db_session, _user(db_session))

    for _ in range(5):
        assert client.post(f"/api/public/dubs/{project.id}/view").status_code == 200

    db_session.refresh(project)
    assert project.view_count == 1


def test_different_signed_in_viewers_each_count(db_session, public_media):
    project = _public_dub(db_session, _user(db_session))
    for viewer in (_user(db_session, "A"), _user(db_session, "B")):
        client.post(f"/api/public/dubs/{project.id}/view", headers=_headers(viewer))

    db_session.refresh(project)
    assert project.view_count == 2


def test_comment_burst_is_limited(db_session, public_media):
    project = _public_dub(db_session, _user(db_session))
    commenter = _user(db_session, "Commenter")

    statuses = [
        client.post(
            f"/api/public/dubs/{project.id}/comments",
            headers=_headers(commenter),
            json={"body": f"Yorum {index}"},
        ).status_code
        for index in range(6)
    ]

    assert statuses[:5] == [201] * 5
    assert statuses[5] == 429


def test_public_dubs_are_paginated(db_session, public_media):
    owner = _user(db_session)
    for index in range(5):
        _public_dub(db_session, owner, f"Dub {index}")

    first = client.get("/api/public/dubs?limit=2")
    second = client.get("/api/public/dubs?limit=2&offset=2")

    assert first.status_code == 200 and len(first.json()) == 2
    assert len(second.json()) == 2
    assert {item["project_id"] for item in first.json()}.isdisjoint(
        {item["project_id"] for item in second.json()}
    )
    assert client.get("/api/public/dubs?limit=500").status_code == 422


def test_public_dubs_like_counts_are_batched_correctly(db_session, public_media):
    owner = _user(db_session)
    liked = _public_dub(db_session, owner, "Liked")
    _public_dub(db_session, owner, "Not liked")
    fan = _user(db_session, "Fan")
    db_session.add_all([
        DubbingLike(project_id=liked.id, user_id=fan.id),
        DubbingLike(project_id=liked.id, user_id=owner.id),
    ])
    db_session.commit()

    items = {item["title"]: item for item in client.get("/api/public/dubs", headers=_headers(fan)).json()}

    assert items["Liked"]["like_count"] == 2 and items["Liked"]["liked_by_me"] is True
    assert items["Not liked"]["like_count"] == 0 and items["Not liked"]["liked_by_me"] is False


@pytest.mark.parametrize(
    "payload",
    [
        {"reason": "made-up-reason"},
        {"reason": "other", "details": "x" * 1001},
    ],
)
def test_report_payload_is_constrained(db_session, public_media, payload):
    project = _public_dub(db_session, _user(db_session))

    response = client.post(f"/api/public/dubs/{project.id}/report", json=payload)

    assert response.status_code == 422


def test_valid_report_is_accepted(db_session, public_media):
    project = _public_dub(db_session, _user(db_session))

    response = client.post(
        f"/api/public/dubs/{project.id}/report", json={"reason": "copyright", "details": "Benim videom."}
    )

    assert response.status_code == 201
