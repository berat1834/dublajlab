"""Keep content reports, with the reported title and owner, after the project is deleted.

Revision ID: f8a9b0c1d2e3
Revises: e7f8a9b0c1d2
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "f8a9b0c1d2e3"
down_revision: Union[str, None] = "e7f8a9b0c1d2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("content_reports", sa.Column("project_title", sa.String(length=255), nullable=True))
    op.add_column("content_reports", sa.Column("project_owner_name", sa.String(length=100), nullable=True))
    op.add_column("content_reports", sa.Column("content_deleted_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("content_reports", "content_deleted_at")
    op.drop_column("content_reports", "project_owner_name")
    op.drop_column("content_reports", "project_title")
