"""Export projeleri hiçbir koşulda "processing" durumunda takılı kalmamalı."""

import asyncio

import pytest

from backend import models_db
from backend.models import JobResponse
from backend.routers import jobs
from backend.tests.conftest import TestingSessionLocal


@pytest.fixture()
def project_factory(db_session, monkeypatch):
    monkeypatch.setattr(jobs, "SessionLocal", TestingSessionLocal)
    user = models_db.User(email="finalize@dublajlab.com", password_hash="x", display_name="Finalize")
    db_session.add(user)
    db_session.commit()

    def create(status: str = "processing") -> str:
        project = models_db.DubbingProject(user_id=user.id, source_type="upload", title="Test", status=status)
        db_session.add(project)
        db_session.commit()
        return project.id

    return create


def _status(project_id: str) -> str:
    db = TestingSessionLocal()
    try:
        return db.query(models_db.DubbingProject).filter(models_db.DubbingProject.id == project_id).one().status
    finally:
        db.close()


def test_startup_marks_interrupted_projects_failed(project_factory):
    interrupted = project_factory("processing")
    completed = project_factory("completed")

    assert jobs.fail_interrupted_projects() == 1
    assert _status(interrupted) == "failed"
    assert _status(completed) == "completed"


def test_project_is_failed_when_job_crashes_unexpectedly(project_factory, monkeypatch):
    project_id = project_factory()

    async def crash(*args, **kwargs):
        raise RuntimeError("beklenmedik çökme")

    async def missing_job(job_id):
        return None

    monkeypatch.setattr(jobs.dubbing_job_service, "run_recording_job", crash)
    monkeypatch.setattr(jobs.job_registry, "get", missing_job)

    with pytest.raises(RuntimeError):
        asyncio.run(jobs.run_recording_job_with_db("job-1", "video-1", [], [], True, True, project_id))
    assert _status(project_id) == "failed"


def test_completed_job_marks_project_completed_with_export(project_factory, monkeypatch):
    project_id = project_factory()

    async def succeed(*args, **kwargs):
        return None

    async def completed_job(job_id):
        return JobResponse(
            job_id=job_id, status="completed", progress=100, message="ok",
            output_video_id="11111111-1111-1111-1111-111111111111", download_url="/x",
        )

    monkeypatch.setattr(jobs.dubbing_job_service, "run_recording_job", succeed)
    monkeypatch.setattr(jobs.job_registry, "get", completed_job)

    asyncio.run(jobs.run_recording_job_with_db("job-2", "video-1", [], [], True, True, project_id))
    assert _status(project_id) == "completed"
    db = TestingSessionLocal()
    try:
        assert db.query(models_db.DubbingExport).filter(models_db.DubbingExport.project_id == project_id).count() == 1
    finally:
        db.close()
