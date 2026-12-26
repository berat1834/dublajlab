from pydantic import BaseModel, EmailStr, ConfigDict, Field, StringConstraints
from datetime import date, datetime
from typing import Annotated, Literal, Optional

# Baştaki/sondaki boşluklar kaydedilmez; aksi halde hesap silme onayı hiç eşleşmez.
DisplayName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=50)]

class UserCreate(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    display_name: DisplayName
    # Older app versions do not send it; the user is then asked before the first upload.
    accept_terms: bool = False

class UserLogin(BaseModel):
    email: EmailStr
    password: str = Field(max_length=1024)

class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    email: str
    display_name: str
    avatar_url: Optional[str] = None
    role: str
    is_active: bool
    membership_tier: str = "free"
    membership_expires_at: Optional[datetime] = None
    has_active_vip: bool = False
    has_password: bool = False
    mfa_enabled: bool = False
    discord_linked: bool = False
    email_verified: bool = False
    email_verification_required: bool = False
    terms_accepted: bool = False
    created_at: datetime
    updated_at: datetime

class ProfileUpdate(BaseModel):
    display_name: DisplayName
    avatar_url: Optional[str] = Field(default=None, max_length=255)

class AccountDeleteRequest(BaseModel):
    confirmation: str = Field(min_length=1, max_length=100)
    password: Optional[str] = Field(default=None, max_length=128)

class Token(BaseModel):
    access_token: Optional[str] = None
    token_type: str
    expires_in: int

class EmailVerificationResendRequest(BaseModel):
    email: EmailStr

class PasswordResetRequest(BaseModel):
    email: EmailStr
    language: Literal["TR", "EN"] = "TR"

class PasswordResetConfirm(BaseModel):
    token: str = Field(min_length=20, max_length=256)
    new_password: str = Field(min_length=1, max_length=128)
    language: Literal["TR", "EN"] = "TR"

class MessageResponse(BaseModel):
    message: str

class MFASetupStartRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)

class MFASetupStartResponse(BaseModel):
    secret: str
    otpauth_uri: str

class MFACodeRequest(BaseModel):
    code: str = Field(min_length=6, max_length=32)

class MFASetupConfirmResponse(BaseModel):
    recovery_codes: list[str]

class MFAVerifyResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int

class MembershipAdminUpdate(BaseModel):
    tier: str = Field(pattern="^(free|vip)$")
    duration_days: int = Field(default=30, ge=1, le=3650)

class ExportResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    project_id: str
    output_video_id: str
    download_url: Optional[str] = None
    duration_seconds: Optional[str] = None
    file_size_bytes: Optional[str] = None
    retention_expires_at: Optional[datetime] = None
    created_at: datetime

class ProjectResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    user_id: Optional[str] = None
    source_type: str
    template_id: Optional[str] = None
    title: str
    duration_seconds: Optional[str] = None
    status: str
    visibility: str
    moderation_status: str
    created_at: datetime
    updated_at: datetime

    # We can include exports if needed, but not strictly necessary for MVP library
    # exports: list[ExportResponse] = []

class ProjectUpdate(BaseModel):
    title: Optional[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]] = None
    visibility: Optional[Literal["private", "public"]] = None

class TopCommentResponse(BaseModel):
    id: str
    user_id: Optional[str] = None
    display_name: str
    body: str
    like_count: int = 0

class PublicDubResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    project_id: str
    user_id: Optional[str] = None
    is_mine: bool = False
    title: str
    display_name: str
    created_at: datetime
    duration_seconds: Optional[str] = None
    download_url: Optional[str] = None
    view_count: int = 0
    like_count: int = 0
    liked_by_me: bool = False
    comment_count: int = 0
    top_comment: Optional[TopCommentResponse] = None

class WeeklyDubResponse(BaseModel):
    week_start: date
    week_end: date
    source: Optional[Literal["auto", "admin"]] = None
    dub: Optional[PublicDubResponse] = None
    # There is a winner, but the viewer blocked the person who made it.
    hidden_by_block: bool = False

class WeeklyDubSelect(BaseModel):
    project_id: str = Field(min_length=1, max_length=36)

ReportReason = Literal["copyright", "inappropriate", "misleading", "personal_data", "other"]


class ContentReportCreate(BaseModel):
    reason: ReportReason
    details: Optional[str] = Field(default=None, max_length=1000)
    # "user": the report is about the person who made the dub or wrote the comment.
    target: Literal["content", "user"] = "content"

class AiResultReportCreate(BaseModel):
    reason: Literal["inappropriate", "misleading", "other"]
    details: Optional[str] = Field(default=None, max_length=1000)

class BlockCreate(BaseModel):
    user_id: str = Field(min_length=1, max_length=36)

class BlockedUserResponse(BaseModel):
    user_id: str
    display_name: str

class ContentReportResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    project_id: str
    reporter_user_id: Optional[str] = None
    reason: str
    details: Optional[str] = None
    project_title: Optional[str] = None
    project_owner_name: Optional[str] = None
    content_deleted_at: Optional[datetime] = None
    project_hidden: bool = False
    target_type: Literal["dub", "comment", "user", "ai_result"] = "dub"
    comment_id: Optional[str] = None
    comment_body: Optional[str] = None
    reported_user_id: Optional[str] = None
    reported_user_name: Optional[str] = None
    comment_hidden: bool = False
    user_disabled: bool = False
    status: str
    created_at: datetime
    reviewed_at: Optional[datetime] = None
    reviewed_by: Optional[str] = None

class CommentCreate(BaseModel):
    body: str

class CommentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    project_id: str
    user_id: str
    display_name: str
    body: str
    created_at: datetime
    is_mine: bool = False
    like_count: int = 0
    liked_by_me: bool = False

class AdminCommentResponse(BaseModel):
    id: str
    project_id: str
    user_id: str
    display_name: str
    body: str
    status: str
    created_at: datetime

class AdminAuditLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    admin_user_id: str
    action: str
    target_type: str
    target_id: str
    details: Optional[str] = None
    created_at: datetime


class DailyTaskResponse(BaseModel):
    key: str
    progress: int = Field(ge=0)
    target: int = Field(ge=1)
    xp: int = Field(ge=0)
    completed: bool


class AchievementResponse(BaseModel):
    key: str
    progress: int = Field(ge=0)
    target: int = Field(ge=1)
    unlocked: bool


class EngagementProgressResponse(BaseModel):
    current_streak: int = Field(ge=0)
    longest_streak: int = Field(ge=0)
    active_today: bool
    today_xp: int = Field(ge=0)
    daily_bonus_xp: int = Field(ge=0)
    all_tasks_completed: bool
    tasks: list[DailyTaskResponse]
    achievements: list[AchievementResponse]
