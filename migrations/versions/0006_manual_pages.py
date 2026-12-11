"""Pages read per day are entered by hand; the automatic page log is dropped.

Revision ID: 0006_manual_pages
Revises: 0005_read_pages_and_characters
Create Date: 2026-12-11
"""

from alembic import op
import sqlalchemy as sa

revision = "0006_manual_pages"
down_revision = "0005_read_pages_and_characters"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "manual_pages",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("pages", sa.Integer(), nullable=False),
    )
    op.drop_index("ix_read_pages_first_read_at", table_name="read_pages")
    op.drop_table("read_pages")


def downgrade() -> None:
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
    op.drop_table("manual_pages")
