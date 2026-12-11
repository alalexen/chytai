"""Add missing indexes and a content hash for saved texts.

Revision ID: 0002_indexes_and_text_hash
Revises: 0001_learning_data
Create Date: 2026-12-11
"""

from alembic import op
import sqlalchemy as sa

revision = "0002_indexes_and_text_hash"
down_revision = "0001_learning_data"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Foreign keys used by cascade deletes and joins had no index.
    op.create_index("ix_cards_word_id", "cards", ["word_id"])
    op.create_index("ix_study_sessions_text_id", "study_sessions", ["text_id"])

    # A hash of original_text makes "is this text already saved?" an index lookup and
    # lets the database reject duplicates when two saves arrive at the same time.
    op.add_column("texts", sa.Column("content_sha256", sa.String(length=64), nullable=True))
    op.execute(
        "UPDATE texts SET content_sha256 = encode(sha256(convert_to(original_text, 'UTF8')), 'hex')"
    )
    duplicates = op.get_bind().execute(
        sa.text("SELECT count(*) FROM (SELECT 1 FROM texts GROUP BY content_sha256 HAVING count(*) > 1) d")
    ).scalar()
    if duplicates:
        raise RuntimeError(
            f"{duplicates} texts are stored more than once with identical content. "
            "Delete the duplicates in Saved Texts (or in the texts table) and run the migration again."
        )
    op.create_index("ix_texts_content_sha256", "texts", ["content_sha256"], unique=True)


def downgrade() -> None:
    op.drop_index("ix_texts_content_sha256", table_name="texts")
    op.drop_column("texts", "content_sha256")
    op.drop_index("ix_study_sessions_text_id", table_name="study_sessions")
    op.drop_index("ix_cards_word_id", table_name="cards")
