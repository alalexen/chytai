"""Shared helpers for tests that need a real PostgreSQL (integration and end-to-end tests).

They run only when HEBREW_READER_TEST_DATABASE_URL points to a database whose name contains
"test": the tests empty every table. In any other case they are skipped, so a developer's real
data can never be touched.
"""

import os
from pathlib import Path

from sqlalchemy.engine import make_url

ROOT = Path(__file__).resolve().parents[1]
TEST_URL = os.environ.get("HEBREW_READER_TEST_DATABASE_URL", "").strip()
READY = bool(TEST_URL) and "test" in (make_url(TEST_URL).database or "")
SKIP_REASON = "set HEBREW_READER_TEST_DATABASE_URL to a database whose name contains 'test'"

_prepared = False


def use_test_database():
    """Point the backend at the test database and bring its schema up to date (once)."""
    global _prepared
    if _prepared:
        return
    os.environ["DATABASE_URL"] = TEST_URL
    from alembic import command
    from alembic.config import Config

    from backend import database

    database._engine = None  # rebuild the engine for the test database
    database._session_factory = None
    config = Config(str(ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(ROOT / "migrations"))
    command.upgrade(config, "head")
    _prepared = True


def empty_all_tables():
    """Remove all rows from the test database."""
    from sqlalchemy import text

    from backend.database import get_engine

    with get_engine().begin() as connection:
        connection.execute(text(
            "TRUNCATE notes, manual_pages, api_usage, study_sessions, review_events, cards, "
            "encounters, words, texts RESTART IDENTITY CASCADE"
        ))
