"""Remember which reading pages were read, and count characters read and scanned.

Revision ID: 0005_read_pages_and_characters
Revises: 0004_notes
Create Date: 2026-12-11
"""

from alembic import op
import sqlalchemy as sa

revision = "0005_read_pages_and_characters"
down_revision = "0004_notes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for column in ("chars_read", "chars_scanned"):
        op.add_column(
            "study_sessions",
            sa.Column(column, sa.Integer(), nullable=False, server_default="0"),
        )
    op.create_table(
        "read_pages",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("text_sha256", sa.String(length=64), nullable=False),
        sa.Column("page_index", sa.Integer(), nullable=False),
        sa.Column("words", sa.Integer(), nullable=False),
        sa.Column("chars", sa.Integer(), nullable=False),
        sa.Column("first_read_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("text_sha256", "page_index", name="uq_read_pages_text_page"),
    )
    op.create_index("ix_read_pages_first_read_at", "read_pages", ["first_read_at"])


def downgrade() -> None:
    op.drop_index("ix_read_pages_first_read_at", table_name="read_pages")
    op.drop_table("read_pages")
    op.drop_column("study_sessions", "chars_scanned")
    op.drop_column("study_sessions", "chars_read")
