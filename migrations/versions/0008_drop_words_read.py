"""Drop the words-read counter: pages read are typed in by the user, characters are counted instead.

Revision ID: 0008_drop_words_read
Revises: 0007_note_marks
Create Date: 2026-12-11
"""

from alembic import op
import sqlalchemy as sa

revision = "0008_drop_words_read"
down_revision = "0007_note_marks"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_column("study_sessions", "words_read")


def downgrade() -> None:
    op.add_column("study_sessions", sa.Column("words_read", sa.Integer(), nullable=False, server_default="0"))
