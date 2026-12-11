"""Unit tests for saved-text validation (no PostgreSQL required)."""

import unittest

from backend.texts import validate_text


class SavedTextValidationTests(unittest.TestCase):
    def test_valid_text_keeps_known_languages_only(self):
        actual = validate_text({
            "text": "  שלום עולם. מה שלומך?  ",
            "translations": {"שלום עולם.": {"en": "Hello world.", "xx": "dropped"}},
        })
        self.assertEqual(actual["text"], "שלום עולם. מה שלומך?")
        self.assertEqual(actual["translations"], {"שלום עולם.": {"en": "Hello world."}})
        self.assertEqual(actual["title"], "שלום עולם. מה שלומך?")

    def test_rejects_empty_text(self):
        with self.assertRaises(ValueError):
            validate_text({"text": "   "})

    def test_rejects_bad_translations(self):
        with self.assertRaises(ValueError):
            validate_text({"text": "ספר", "translations": {"ספר": "book"}})



class ConflictRetryTests(unittest.TestCase):
    def test_retries_once_after_an_integrity_error(self):
        from sqlalchemy.exc import IntegrityError

        from backend.database import retry_on_conflict

        calls = []

        def flaky():
            calls.append(1)
            if len(calls) == 1:
                raise IntegrityError("insert", {}, Exception("duplicate"))
            return "saved"

        self.assertEqual(retry_on_conflict(flaky), "saved")
        self.assertEqual(len(calls), 2)

    def test_gives_up_after_the_last_attempt(self):
        from sqlalchemy.exc import IntegrityError

        from backend.database import retry_on_conflict

        def always_fails():
            raise IntegrityError("insert", {}, Exception("duplicate"))

        with self.assertRaises(IntegrityError):
            retry_on_conflict(always_fails)

    def test_same_text_gets_the_same_digest(self):
        from backend.repositories.learning_repository import text_digest

        self.assertEqual(text_digest("שלום"), text_digest("שלום"))
        self.assertNotEqual(text_digest("שלום"), text_digest("שלום."))


if __name__ == "__main__":
    unittest.main()
