import os
import subprocess
import sys
from pathlib import Path

import pytest

from backend import config

ROOT = Path(__file__).resolve().parents[2]


def test_database_address_is_required_on_the_live_server(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    for value in (None, "", "   "):
        monkeypatch.delenv("DATABASE_URL", raising=False)
        if value is not None:
            monkeypatch.setenv("DATABASE_URL", value)
        with pytest.raises(ValueError, match="DATABASE_URL"):
            config.database_url(default="sqlite:///x.db")

    monkeypatch.setenv("DATABASE_URL", "postgresql://db/app")
    assert config.database_url(default="sqlite:///x.db") == "postgresql://db/app"


def test_database_address_is_optional_on_a_developer_machine(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("APP_ENV", raising=False)
    assert config.database_url(default="sqlite:///x.db") == "sqlite:///x.db"


def test_misspelt_environment_is_refused(monkeypatch):
    monkeypatch.setenv("APP_ENV", "prodution")
    with pytest.raises(ValueError, match="APP_ENV"):
        config.app_environment()
    monkeypatch.setenv("APP_ENV", " Production ")
    assert config.app_environment() == "production"
    monkeypatch.setenv("APP_ENV", "")
    assert config.app_environment() == "development"


def test_live_server_does_not_start_without_a_database_address():
    environment = {key: value for key, value in os.environ.items() if key != "DATABASE_URL"}
    # Empty, not missing: a developer's .env file must not fill it in.
    environment.update(APP_ENV="production", JWT_SECRET="a-long-test-secret-value", DATABASE_URL="")
    result = subprocess.run(
        [sys.executable, "-c", "import backend.main"],
        cwd=ROOT, env=environment, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60,
    )
    assert result.returncode != 0
    assert "DATABASE_URL" in result.stderr
