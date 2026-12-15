import pytest
from fastapi.testclient import TestClient
from backend.main import app
from datetime import datetime, timezone

from backend import auth, models_db
from backend.models_db import EmailDeliveryEvent, User, DubbingProject, Payment
from backend.services.session_service import SESSION_COOKIE_NAME

client = TestClient(app)

def test_admin_metrics_forbidden_for_user(auth_headers_factory):
    headers = auth_headers_factory(role="user")
    response = client.get("/api/admin/ops/metrics", headers=headers)
    assert response.status_code == 403


def test_admin_metrics_requires_mfa_step_up(auth_headers_factory):
    headers = auth_headers_factory(role="admin", mfa_verified=False)
    response = client.get("/api/admin/ops/metrics", headers=headers)
    assert response.status_code == 403


def test_admin_metrics_success_for_admin(auth_headers_factory, db_session):
    headers = auth_headers_factory(role="admin")
    db_session.add(EmailDeliveryEvent(
        webhook_id="admin-metric-event",
        event_type="email.delivered",
        email_id="email_123",
        recipient_domain="example.test",
        occurred_at=datetime.now(timezone.utc),
    ))
    db_session.commit()
    
    # Check successful response
    response = client.get("/api/admin/ops/metrics", headers=headers)
    assert response.status_code == 200
    data = response.json()
    
    assert data["app_status"] == "ok"
    assert "database_connected" in data
    assert "redis_configured" in data
    assert "ffmpeg_available" in data
    assert "total_users" in data
    assert "recent_failed_jobs" in data
    assert "storage_provider" in data
    assert "storage_configured" in data
    assert "storage_accessible" in data
    assert data["email_events_24h"] == 1
    assert data["email_delivered_24h"] == 1
    assert data["email_bounced_24h"] == 0
    assert data["email_last_event_at"] is not None
    assert "S3_ACCESS_KEY_ID" not in response.text
    assert "S3_SECRET_ACCESS_KEY" not in response.text
    assert "S3_ENDPOINT_URL" not in response.text


def test_admin_route_with_cookie_session_only_asks_for_mfa(db_session, monkeypatch):
    """After the 10 minute admin token expires only the session cookie is left."""
    monkeypatch.setenv("AUTH_SESSION_COOKIE_ENABLED", "true")
    admin = models_db.User(
        email="cookie-admin@example.com", display_name="Cookie", role="admin", mfa_enabled=True
    )
    db_session.add(admin)
    db_session.commit()
    cookie_client = TestClient(app, cookies={
        SESSION_COOKIE_NAME: auth.create_access_token({"sub": admin.id})
    })
    response = cookie_client.get("/api/admin/reports")
    assert response.status_code == 403
    assert "doğrulama kodunu" in response.json()["detail"]


def test_admin_accounts_cannot_lose_vip(db_session, auth_headers_factory):
    headers = auth_headers_factory(role="admin", mfa_verified=True)
    admin = models_db.User(email="other-admin@example.com", display_name="Other", role="admin")
    db_session.add(admin)
    db_session.commit()
    response = client.patch(
        f"/api/admin/users/{admin.id}/membership",
        headers=headers, json={"tier": "free", "duration_days": 30},
    )
    assert response.status_code == 400
