"""Count characters sent to the Google translation and speech services.

Revision ID: 0009_api_usage
Revises: 0008_drop_words_read
Create Date: 2026-12-18
"""

from alembic import op
import sqlalchemy as sa

revision = "0009_api_usage"
down_revision = "0008_drop_words_read"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "api_usage",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("service", sa.String(length=20), primary_key=True),
        sa.Column("characters", sa.Integer(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("api_usage")
