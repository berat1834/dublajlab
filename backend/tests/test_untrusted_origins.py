"""Sahibi doğrulanamayan dublajlab.vercel.app, CORS ve OAuth dönüşünde asla kabul edilmez."""

from fastapi.testclient import TestClient

from backend import config
from backend.main import app
from backend.routers.oauth_router import resolve_return_origin

UNTRUSTED = "https://dublajlab.vercel.app"


def test_untrusted_origin_is_dropped_even_when_configured(monkeypatch):
    monkeypatch.setenv("ALLOWED_ORIGINS", f"{UNTRUSTED},https://www.dublajlab.com.tr")
    origins = config.allowed_origins()
    assert UNTRUSTED not in origins
    assert "https://www.dublajlab.com.tr" in origins
    assert "https://dublajlab-sigma.vercel.app" in origins


def test_oauth_never_returns_to_untrusted_origin(monkeypatch):
    monkeypatch.setenv("ALLOWED_ORIGINS", UNTRUSTED)
    assert resolve_return_origin(UNTRUSTED) is None
    assert resolve_return_origin("https://www.dublajlab.com.tr") == "https://www.dublajlab.com.tr"


def test_cors_does_not_allow_untrusted_origin():
    response = TestClient(app).get("/api/templates", headers={"Origin": UNTRUSTED})
    assert "access-control-allow-origin" not in response.headers
