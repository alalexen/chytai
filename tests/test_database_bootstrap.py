"""Tests for PostgreSQL bootstrap decisions that do not start a server."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import bootstrap_db


class DatabaseBootstrapTests(unittest.TestCase):
    def test_managed_url_is_detected_for_existing_cluster(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            data_dir = Path(temp_dir)
            (data_dir / "PG_VERSION").write_text("15\n", encoding="utf-8")

            with patch.object(bootstrap_db, "DATA_DIR", data_dir):
                port = bootstrap_db.local_managed_port(
                    "postgresql+psycopg://127.0.0.1:55432/hebrew_reader"
                )

            self.assertEqual(port, 55432)

    def test_remote_database_is_never_treated_as_managed(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            data_dir = Path(temp_dir)
            (data_dir / "PG_VERSION").write_text("15\n", encoding="utf-8")

            with patch.object(bootstrap_db, "DATA_DIR", data_dir):
                port = bootstrap_db.local_managed_port(
                    "postgresql+psycopg://db.example.com:5432/hebrew_reader"
                )

            self.assertIsNone(port)

    def test_existing_managed_config_does_not_override_external_local_url(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            data_dir = Path(temp_dir)
            (data_dir / "PG_VERSION").write_text("15\n", encoding="utf-8")
            config = {"port": 55432}

            with patch.object(bootstrap_db, "DATA_DIR", data_dir):
                matches = bootstrap_db.database_url_matches_managed(
                    "postgresql+psycopg://127.0.0.1:5432/hebrew_reader",
                    config,
                )

            self.assertFalse(matches)

    def test_different_database_name_is_not_managed(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            data_dir = Path(temp_dir)
            (data_dir / "PG_VERSION").write_text("15\n", encoding="utf-8")

            with patch.object(bootstrap_db, "DATA_DIR", data_dir):
                port = bootstrap_db.local_managed_port(
                    "postgresql+psycopg://127.0.0.1:55432/company_database"
                )

            self.assertIsNone(port)

    def test_connection_env_carries_credentials_without_a_command_line(self):
        env = bootstrap_db.connection_env(
            "postgresql+psycopg://reader:s3cret@localhost:55432/hebrew_reader"
        )

        self.assertEqual(env["PGUSER"], "reader")
        self.assertEqual(env["PGPASSWORD"], "s3cret")

    def test_connection_env_without_credentials_adds_nothing(self):
        with patch.dict(bootstrap_db.os.environ, {}, clear=True):
            env = bootstrap_db.connection_env("postgresql+psycopg://localhost:55432/hebrew_reader")

        self.assertNotIn("PGPASSWORD", env)
        self.assertNotIn("PGUSER", env)

    def test_new_cluster_requires_passwords_and_hides_them_from_the_command_line(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            data_dir = Path(temp_dir) / "postgres"
            captured = {}

            def fake_run(args, **kwargs):
                captured["args"] = args
                pwfile = next(a for a in args if a.startswith("--pwfile="))
                captured["file_content"] = Path(pwfile.split("=", 1)[1]).read_text()

            with (
                patch.object(bootstrap_db, "DATA_DIR", data_dir),
                patch.object(bootstrap_db, "APP_HOME", Path(temp_dir)),
                patch.object(bootstrap_db, "run", side_effect=fake_run),
            ):
                bootstrap_db.initialize_cluster(Path("/usr/bin"), "pw-for-test")

            self.assertIn("--auth-host=scram-sha-256", captured["args"])
            self.assertIn("--auth-local=peer", captured["args"])
            self.assertNotIn("trust", " ".join(captured["args"]))
            self.assertNotIn("pw-for-test", " ".join(captured["args"]))
            self.assertEqual(captured["file_content"].strip(), "pw-for-test")

    def test_private_files_are_owner_only_even_if_they_existed(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            target = Path(temp_dir) / ".env"
            target.write_text("OLD=1\n")
            target.chmod(0o644)

            bootstrap_db.write_private_file(target, "DATABASE_URL=x\n")

            self.assertEqual(target.stat().st_mode & 0o777, 0o600)
            self.assertEqual(target.read_text(), "DATABASE_URL=x\n")


if __name__ == "__main__":
    unittest.main()
