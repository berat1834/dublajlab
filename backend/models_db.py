import uuid
from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, String, Date, DateTime, Integer, Text, UniqueConstraint
from sqlalchemy.sql import func
from sqlalchemy.dialects.postgresql import UUID
from backend.database import Base

# Raise this when the terms of use change in a way users must accept again.
TERMS_VERSION = "2026-12-25"

class User(Base):
    __tablename__ = "users"

    # Use string for UUID if SQLite, but SQLAlchemy handles UUID objects ok with String(36)
    id = Column(String(36), primary_key=True, index=True, default=lambda: str(uuid.uuid4()))
    email = Column(String(255), unique=True, index=True, nullable=False)
    password_hash = Column(String(255), nullable=True) # Nullable for OAuth users
    display_name = Column(String(100), nullable=False)
    avatar_url = Column(String(255), nullable=True)
    google_id = Column(String(255), unique=True, index=True, nullable=True)
    discord_id = Column(String(255), unique=True, index=True, nullable=True)
    email_verified = Column(Boolean, default=False, nullable=False)
    email_verification_token_hash = Column(String(64), nullable=True)
    email_verification_expires_at = Column(DateTime(timezone=True), nullable=True)
    password_reset_token_hash = Column(String(64), nullable=True, index=True)
    password_reset_expires_at = Column(DateTime(timezone=True), nullable=True)
    password_changed_at = Column(DateTime(timezone=True), nullable=True)
    # "Log out everywhere": sessions started before this moment are refused.
    sessions_revoked_at = Column(DateTime(timezone=True), nullable=True)
    role = Column(String(50), default="user", nullable=False)
    terms_version = Column(String(20), nullable=True)
    terms_accepted_at = Column(DateTime(timezone=True), nullable=True)
    is_active = Column(Boolean, default=True)
    membership_tier = Column(String(20), default="free", nullable=False)
    membership_expires_at = Column(DateTime(timezone=True), nullable=True)
    mfa_enabled = Column(Boolean, default=False, nullable=False)
    mfa_secret_encrypted = Column(String(255), nullable=True)
    mfa_pending_secret_encrypted = Column(String(255), nullable=True)
    mfa_recovery_code_hashes = Column(Text, nullable=True)
    mfa_last_totp_step = Column(Integer, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    @property
    def has_password(self) -> bool:
        """Expose password availability without ever exposing the hash."""
        return bool(self.password_hash)

    @property
    def terms_accepted(self) -> bool:
        """False again when the terms change, so the user is asked once more."""
        return self.terms_version == TERMS_VERSION

    def accept_terms(self) -> None:
        self.terms_version = TERMS_VERSION
        self.terms_accepted_at = datetime.now(timezone.utc)


class UserBlock(Base):
    __tablename__ = "user_blocks"

    blocker_id = Column(String(36), primary_key=True)
    blocked_id = Column(String(36), primary_key=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class DubbingProject(Base):
    __tablename__ = "dubbing_projects"

    id = Column(String(36), primary_key=True, index=True, default=lambda: str(uuid.uuid4()))
    user_id = Column(String(36), index=True, nullable=True) # Optional link to User
    source_type = Column(String(50), nullable=False) # 'upload' or 'template'
    template_id = Column(String(100), nullable=True)
    title = Column(String(255), nullable=False)
    duration_seconds = Column(String(50), nullable=True)
    status = Column(String(50), default="processing", nullable=False) # processing, completed, failed
    visibility = Column(String(50), default="private", nullable=False) # private, public
    moderation_status = Column(String(50), default="visible", nullable=False) # visible, hidden, under_review
    view_count = Column(Integer, default=0, nullable=False)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

class DubbingLike(Base):
    __tablename__ = "dubbing_likes"

    id = Column(String(36), primary_key=True, index=True, default=lambda: str(uuid.uuid4()))
    project_id = Column(String(36), index=True, nullable=False)
    user_id = Column(String(36), index=True, nullable=False)

    created_at = Column(DateTime(timezone=True), server_default=func.now())

    # User can only like a project once
    __table_args__ = (
        UniqueConstraint('project_id', 'user_id', name='uq_project_user_like'),
    )

class DubbingComment(Base):
    __tablename__ = "dubbing_comments"

    id = Column(String(36), primary_key=True, index=True, default=lambda: str(uuid.uuid4()))
    project_id = Column(String(36), index=True, nullable=False)
    user_id = Column(String(36), index=True, nullable=False)
    body = Column(String(500), nullable=False)
    status = Column(String(50), default="visible", nullable=False) # visible, hidden

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    hidden_at = Column(DateTime(timezone=True), nullable=True)
    hidden_by = Column(String(36), nullable=True)

class CommentLike(Base):
    __tablename__ = "comment_likes"

    # The pair is the key: a user can like a comment only once.
    comment_id = Column(String(36), primary_key=True)
    user_id = Column(String(36), primary_key=True, index=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())

class WeeklyDub(Base):
    __tablename__ = "weekly_dubs"

    week_start = Column(Date, primary_key=True) # Monday, Turkish time
    project_id = Column(String(36), index=True, nullable=False)
    source = Column(String(10), nullable=False) # auto, admin
    selected_by = Column(String(36), nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())

class ContentReport(Base):
    __tablename__ = "content_reports"

    id = Column(String(36), primary_key=True, index=True, default=lambda: str(uuid.uuid4()))
    project_id = Column(String(36), index=True, nullable=False)
    reporter_user_id = Column(String(36), index=True, nullable=True) # nullable for anonymous reporters
    reason = Column(String(50), nullable=False)
    details = Column(String(1000), nullable=True)
    status = Column(String(50), default="pending", nullable=False) # pending, reviewed, dismissed, action_taken
    # Snapshot of the reported dub: the report stays after the dub is deleted.
    project_title = Column(String(255), nullable=True)
    project_owner_name = Column(String(100), nullable=True)
    # What was reported: the dub, one comment on it, or the person behind either.
    target_type = Column(String(10), default="dub", server_default="dub", nullable=False)
    comment_id = Column(String(36), nullable=True)
    comment_body = Column(String(500), nullable=True)
    reported_user_id = Column(String(36), index=True, nullable=True)
    reported_user_name = Column(String(100), nullable=True)
    content_deleted_at = Column(DateTime(timezone=True), nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    reviewed_at = Column(DateTime(timezone=True), nullable=True)
    reviewed_by = Column(String(36), nullable=True)

class DubbingExport(Base):
    __tablename__ = "dubbing_exports"

    id = Column(String(36), primary_key=True, index=True, default=lambda: str(uuid.uuid4()))
    project_id = Column(String(36), index=True, nullable=False)
    output_video_id = Column(String(100), nullable=False)
    download_url = Column(String(500), nullable=True)
    duration_seconds = Column(String(50), nullable=True)
    file_size_bytes = Column(String(50), nullable=True)
    retention_expires_at = Column(DateTime(timezone=True), nullable=True) # None = permanent, or specific date

    created_at = Column(DateTime(timezone=True), server_default=func.now())

class Payment(Base):
    __tablename__ = "payments"

    id = Column(String(36), primary_key=True, index=True, default=lambda: str(uuid.uuid4()))
    user_id = Column(String(36), index=True, nullable=False)
    provider = Column(String(50), default="shopier", nullable=False)
    provider_order_id = Column(String(100), nullable=True)
    amount = Column(Integer, nullable=False)
    currency = Column(String(10), default="TRY", nullable=False)
    plan = Column(String(50), nullable=False)
    status = Column(String(50), default="pending", nullable=False) # pending, paid, failed, cancelled
    raw_event = Column(String(2000), nullable=True) # Ensure this is safe text, no raw card data

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

class AdminAuditLog(Base):
    __tablename__ = "admin_audit_logs"

    id = Column(String(36), primary_key=True, index=True, default=lambda: str(uuid.uuid4()))
    admin_user_id = Column(String(36), index=True, nullable=False)
    action = Column(String(80), nullable=False)
    target_type = Column(String(50), nullable=False)
    target_id = Column(String(100), nullable=False)
    details = Column(String(500), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class EmailDeliveryEvent(Base):
    __tablename__ = "email_delivery_events"

    id = Column(String(36), primary_key=True, index=True, default=lambda: str(uuid.uuid4()))
    webhook_id = Column(String(100), unique=True, index=True, nullable=False)
    event_type = Column(String(50), index=True, nullable=False)
    email_id = Column(String(100), index=True, nullable=True)
    recipient_domain = Column(String(255), nullable=True)
    failure_reason = Column(String(500), nullable=True)
    occurred_at = Column(DateTime(timezone=True), index=True, nullable=False)
    received_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class BackupStatus(Base):
    """One row (id 1): ops/db-backup writes the last success, the server reads it."""

    __tablename__ = "backup_status"

    id = Column(Integer, primary_key=True)
    last_success_at = Column(DateTime(timezone=True), nullable=False)
    last_key = Column(String(255), nullable=True)
    last_alert_at = Column(DateTime(timezone=True), nullable=True)


class RevokedSession(Base):
    """Logged-out sessions, kept until their token would have expired anyway."""

    __tablename__ = "revoked_sessions"

    session_id = Column(String(64), primary_key=True)
    expires_at = Column(DateTime(timezone=True), index=True, nullable=False)


class ProductMetricDaily(Base):
    __tablename__ = "product_metric_daily"

    event_date = Column(Date, primary_key=True, nullable=False)
    event_name = Column(String(40), primary_key=True, nullable=False)
    event_count = Column(Integer, nullable=False, default=0)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)
