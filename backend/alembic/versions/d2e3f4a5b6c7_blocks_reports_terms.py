"""Blocking users, reports about comments and users, accepted terms.

Revision ID: d2e3f4a5b6c7
Revises: c1d2e3f4a5b6
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "d2e3f4a5b6c7"
down_revision: Union[str, None] = "c1d2e3f4a5b6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "user_blocks",
        sa.Column("blocker_id", sa.String(length=36), nullable=False),
        sa.Column("blocked_id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.PrimaryKeyConstraint("blocker_id", "blocked_id"),
    )
    op.create_index("ix_user_blocks_blocked_id", "user_blocks", ["blocked_id"])
    # The server default keeps the previous version working while it still serves.
    op.add_column(
        "content_reports",
        sa.Column("target_type", sa.String(length=10), server_default="dub", nullable=False),
    )
    op.add_column("content_reports", sa.Column("comment_id", sa.String(length=36), nullable=True))
    op.add_column("content_reports", sa.Column("comment_body", sa.String(length=500), nullable=True))
    op.add_column("content_reports", sa.Column("reported_user_id", sa.String(length=36), nullable=True))
    op.add_column("content_reports", sa.Column("reported_user_name", sa.String(length=100), nullable=True))
    op.create_index("ix_content_reports_reported_user_id", "content_reports", ["reported_user_id"])
    op.add_column("users", sa.Column("terms_version", sa.String(length=20), nullable=True))
    op.add_column("users", sa.Column("terms_accepted_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "terms_accepted_at")
    op.drop_column("users", "terms_version")
    op.drop_index("ix_content_reports_reported_user_id", table_name="content_reports")
    for column in ("reported_user_name", "reported_user_id", "comment_body", "comment_id", "target_type"):
        op.drop_column("content_reports", column)
    op.drop_index("ix_user_blocks_blocked_id", table_name="user_blocks")
    op.drop_table("user_blocks")
