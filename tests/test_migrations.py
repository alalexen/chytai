"""The migration history must stay one straight line that matches the models (no database needed)."""

import unittest
from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory

from backend.database import Base
from backend import models  # noqa: F401

ROOT = Path(__file__).resolve().parents[1]


class MigrationHistoryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        config = Config(str(ROOT / "alembic.ini"))
        config.set_main_option("script_location", str(ROOT / "migrations"))
        cls.script = ScriptDirectory.from_config(config)

    def test_history_has_a_single_head(self):
        self.assertEqual(len(self.script.get_heads()), 1)

    def test_every_revision_follows_the_previous_one(self):
        revisions = list(self.script.walk_revisions())  # newest first
        for newer, older in zip(revisions, revisions[1:]):
            self.assertEqual(newer.down_revision, older.revision)
        self.assertIsNone(revisions[-1].down_revision)

    def test_new_tables_are_created_by_migrations(self):
        created = "\n".join(
            path.read_text() for path in (ROOT / "migrations" / "versions").glob("*.py")
        )
        for table in Base.metadata.tables:
            self.assertIn(f'"{table}"', created, f"No migration creates the {table} table")


if __name__ == "__main__":
    unittest.main()
