"""Count the words read in each activity record.

Revision ID: 0003_activity_words_read
Revises: 0002_indexes_and_text_hash
Create Date: 2026-12-11
"""

from alembic import op
import sqlalchemy as sa

revision = "0003_activity_words_read"
down_revision = "0002_indexes_and_text_hash"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "study_sessions",
        sa.Column("words_read", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    op.drop_column("study_sessions", "words_read")
