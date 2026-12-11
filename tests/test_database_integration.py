"""Backend features against a real PostgreSQL.

Runs only when HEBREW_READER_TEST_DATABASE_URL points to a database whose name contains
"test": the tests empty every table. Without the variable (or in the normal app environment)
they are skipped, so a developer's real data can never be touched.
"""

import os
import threading
import unittest
from pathlib import Path

from sqlalchemy.engine import make_url

TEST_URL = os.environ.get("HEBREW_READER_TEST_DATABASE_URL", "").strip()
ROOT = Path(__file__).resolve().parents[1]


def is_test_database(url):
    return bool(url) and "test" in (make_url(url).database or "")


READY = is_test_database(TEST_URL)


def setUpModule():
    if not READY:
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


@unittest.skipUnless(READY, "set HEBREW_READER_TEST_DATABASE_URL to a *test* database")
class DatabaseFeatureTests(unittest.TestCase):
    def setUp(self):
        from sqlalchemy import text

        from backend.database import get_engine

        with get_engine().begin() as connection:
            connection.execute(text(
                "TRUNCATE notes, read_pages, study_sessions, review_events, cards, "
                "encounters, words, texts RESTART IDENTITY CASCADE"
            ))

    def test_notes_are_created_renamed_listed_and_deleted(self):
        from backend.notes import delete_note, list_notes, rename_note, save_note

        first = save_note({"text": "  קורא ספר  ", "source": "Chapter 1"})
        second = save_note({"text": "בית", "title": "House"})
        self.assertEqual(first["title"], "קורא ספר")
        self.assertEqual([note["id"] for note in list_notes()], [second["id"], first["id"]])
        self.assertEqual(rename_note(first["id"], {"title": "Reading"})["title"], "Reading")
        self.assertIsNone(rename_note(9999, {"title": "x"}))
        self.assertTrue(delete_note(first["id"]))
        self.assertFalse(delete_note(first["id"]))
        self.assertEqual(len(list_notes()), 1)

    def test_texts_merge_translations_and_keep_a_chosen_title(self):
        from backend.texts import delete_text, list_texts, rename_text, save_text

        saved = save_text({"text": "שלום עולם.", "translations": {"שלום עולם.": {"en": "Hello world."}}})
        self.assertEqual(saved["title"], "שלום עולם.")
        again = save_text({"text": "שלום עולם.", "translations": {"עוד.": {"en": "More."}}, "title": "Greeting"})
        self.assertEqual(again["id"], saved["id"])
        self.assertEqual(set(again["translations"]), {"שלום עולם.", "עוד."})
        self.assertEqual(again["title"], "Greeting")
        self.assertEqual(rename_text(saved["id"], {"title": "Hello"})["title"], "Hello")
        self.assertEqual(len(list_texts()), 1)
        self.assertTrue(delete_text(saved["id"]))
        self.assertEqual(list_texts(), [])

    def test_a_flashcard_is_saved_once_rated_and_deleted(self):
        from backend.flashcards import delete_flashcard, list_flashcards, rate_flashcard, save_flashcard

        card = {"word": "ספר", "sentence": "אני קורא ספר.", "translations": {"en": "book", "ru": "", "uk": ""}}
        save_flashcard(card)
        cards = save_flashcard({**card, "translations": {"en": "a book", "ru": "", "uk": ""}})
        self.assertEqual(len(cards), 1)
        self.assertEqual(cards[0]["translations"]["en"], "a book")
        rated = rate_flashcard(cards[0]["id"], "good")
        self.assertEqual(rated["state"], "review")
        self.assertIsNotNone(rated["nextReviewAt"])
        self.assertIsNone(rate_flashcard(9999, "good"))
        with self.assertRaises(ValueError):
            rate_flashcard(cards[0]["id"], "maybe")
        self.assertTrue(delete_flashcard(cards[0]["id"]))
        self.assertEqual(list_flashcards(), [])

    def test_simultaneous_saves_of_one_word_make_one_card(self):
        from backend.flashcards import list_flashcards, save_flashcard

        card = {"word": "חתול", "sentence": "", "translations": {"en": "cat", "ru": "", "uk": ""}}
        threads = [threading.Thread(target=save_flashcard, args=(card,)) for _ in range(5)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(len(list_flashcards()), 1)

    def test_progress_combines_activity_reviews_and_new_words(self):
        from backend.activity import record_activity
        from backend.flashcards import rate_flashcard, save_flashcard
        from backend.stats import get_stats

        cards = save_flashcard({"word": "ספר", "sentence": "", "translations": {"en": "book", "ru": "", "uk": ""}})
        rate_flashcard(cards[0]["id"], "good")
        record_activity({"mode": "read", "seconds": 90, "words": 250, "chars": 1200, "scanned": 300})
        record_activity({"mode": "study", "seconds": 30})
        stats = get_stats(7)
        today = stats["days"][-1]
        self.assertEqual(len(stats["days"]), 7)
        self.assertEqual((today["read_seconds"], today["study_seconds"]), (90, 30))
        self.assertEqual((today["words_read"], today["chars_read"], today["chars_scanned"]), (250, 1200, 300))
        self.assertEqual((today["reviews"], today["new_words"]), (1, 1))
        self.assertEqual((stats["streak"], stats["retention"], stats["due"]), (1, 100, 0))

    def test_a_page_counts_as_new_only_the_first_time_it_is_read(self):
        from backend.reading import read_words_by_day, record_pages

        page = {"hash": "a" * 64, "index": 0, "words": 250, "chars": 1200}
        self.assertEqual(record_pages({"pages": [page]}), {"new": 1})
        self.assertEqual(record_pages({"pages": [page]}), {"new": 0})
        self.assertEqual(record_pages({"pages": [page, {**page, "index": 1, "words": 100}]}), {"new": 1})
        self.assertEqual(sum(read_words_by_day()["days"].values()), 350)


if __name__ == "__main__":
    unittest.main()
