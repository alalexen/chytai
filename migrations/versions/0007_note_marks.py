"""Let notes keep coloured underlines on parts of their text.

Revision ID: 0007_note_marks
Revises: 0006_manual_pages
Create Date: 2026-12-11
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "0007_note_marks"
down_revision = "0006_manual_pages"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("notes", sa.Column("marks", JSONB(), nullable=False, server_default="[]"))


def downgrade() -> None:
    op.drop_column("notes", "marks")
