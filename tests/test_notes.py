"""Unit tests for note and title validation (no PostgreSQL required)."""

import unittest

from backend.notes import validate_note
from backend.texts import validate_text
from backend.titles import auto_title, clean_title


class TitleTests(unittest.TestCase):
    def test_auto_title_collapses_whitespace_and_shortens(self):
        self.assertEqual(auto_title("שלום\n  עולם"), "שלום עולם")
        self.assertEqual(len(auto_title("מילה " * 100)), 80)

    def test_clean_title_trims_and_rejects_empty_or_long(self):
        self.assertEqual(clean_title("  My  note "), "My note")
        for bad in ("", "   ", None, 5, "x" * 241):
            with self.assertRaises(ValueError, msg=repr(bad)):
                clean_title(bad)


class NoteValidationTests(unittest.TestCase):
    def test_default_title_comes_from_the_text(self):
        note = validate_note({"text": "  אני קורא ספר  ", "source": "Chapter 1"})
        self.assertEqual(note, {"title": "אני קורא ספר", "body": "אני קורא ספר", "source_title": "Chapter 1"})

    def test_own_title_wins(self):
        self.assertEqual(validate_note({"text": "ספר", "title": "Book"})["title"], "Book")

    def test_rejects_bad_notes(self):
        for payload in ({}, {"text": "  "}, {"text": "x" * 5001}, {"text": "ספר", "source": 3}, {"text": "ספר", "title": "x" * 300}):
            with self.assertRaises(ValueError, msg=payload):
                validate_note(payload)


class TextTitleTests(unittest.TestCase):
    def test_text_keeps_a_given_title(self):
        self.assertEqual(validate_text({"text": "שלום", "title": "Greeting"})["title"], "Greeting")
        self.assertEqual(validate_text({"text": "שלום"})["title"], "שלום")


class MarkValidationTests(unittest.TestCase):
    def test_accepts_sorted_non_overlapping_marks_inside_the_text(self):
        from backend.notes import validate_marks

        marks = [{"start": 5, "end": 8, "color": "blue"}, {"start": 0, "end": 5, "color": "red"}]
        self.assertEqual([m["start"] for m in validate_marks(marks, 10)], [0, 5])
        self.assertEqual(validate_marks([], 10), [])

    def test_rejects_bad_marks(self):
        from backend.notes import validate_marks

        for bad in (
            [{"start": 0, "end": 11, "color": "red"}],
            [{"start": 3, "end": 3, "color": "red"}],
            [{"start": 0, "end": 5, "color": "pink"}],
            [{"start": 0, "end": 5, "color": "red"}, {"start": 4, "end": 8, "color": "blue"}],
            [{"start": 0.5, "end": 5, "color": "red"}],
            [{"start": True, "end": 5, "color": "red"}],
            ["mark"],
            "marks",
        ):
            with self.assertRaises(ValueError, msg=bad):
                validate_marks(bad, 10)


class ManualPagesValidationTests(unittest.TestCase):
    def test_valid_entry_and_bad_entries(self):
        from datetime import date

        from backend.manual_pages import validate_entry

        self.assertEqual(validate_entry({"day": "2026-12-11", "pages": 5}), (date(2026, 12, 11), 5))
        self.assertEqual(validate_entry({"day": "2020-01-01", "pages": 0})[1], 0)
        for bad in (
            {"day": "2026-12-11", "pages": -1},
            {"day": "2026-12-11", "pages": 1001},
            {"day": "2026-12-11", "pages": 1.5},
            {"day": "2026-12-11", "pages": True},
            {"day": "2026-12-11"},
            {"day": "yesterday", "pages": 1},
            {"day": "2999-01-01", "pages": 1},
            {"pages": 1},
            "page",
        ):
            with self.assertRaises(ValueError, msg=bad):
                validate_entry(bad)


if __name__ == "__main__":
    unittest.main()
