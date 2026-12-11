"""Kayıt ve doğrulama e-postası uç noktaları e-posta bombası için kullanılamamalı."""

from fastapi.testclient import TestClient

from backend.main import app
from backend.routers import auth_router

client = TestClient(app)
STRONG_PASSWORD = "Sunset-River-2026"


def _register(email: str):
    return client.post(
        "/api/auth/register",
        json={"email": email, "password": STRONG_PASSWORD, "display_name": "Limit User"},
    )


def test_resend_verification_is_rate_limited_per_address(monkeypatch):
    sent: list[str] = []
    monkeypatch.setenv("EMAIL_VERIFICATION_REQUIRED", "true")
    monkeypatch.setattr(
        auth_router, "send_verification_email", lambda **kwargs: sent.append(kwargs["recipient"])
    )
    assert _register("victim-resend@dublajlab.com").status_code == 200
    sent.clear()

    statuses = [
        client.post(
            "/api/auth/resend-verification", json={"email": "victim-resend@dublajlab.com"}
        ).status_code
        for _ in range(5)
    ]

    assert statuses[:3] == [200, 200, 200]
    assert statuses[3:] == [429, 429]
    assert len(sent) == 3


def test_resend_verification_limit_also_counts_unknown_addresses():
    # Bilinmeyen adresler de sayılır; sınır hesabın var olup olmadığını ele vermez.
    statuses = [
        client.post(
            "/api/auth/resend-verification", json={"email": "nobody-here@dublajlab.com"}
        ).status_code
        for _ in range(4)
    ]
    assert statuses == [200, 200, 200, 429]
    assert "Retry-After" in client.post(
        "/api/auth/resend-verification", json={"email": "nobody-here@dublajlab.com"}
    ).headers


def test_registration_is_rate_limited_per_ip(monkeypatch):
    monkeypatch.setenv("EMAIL_VERIFICATION_REQUIRED", "false")
    statuses = [_register(f"bulk-{index}@dublajlab.com").status_code for index in range(11)]

    assert statuses[:10] == [200] * 10
    assert statuses[10] == 429
