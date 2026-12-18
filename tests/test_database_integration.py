"""Backend features against a real PostgreSQL (see tests/support.py for when they run)."""

import threading
import unittest

from tests import support


def setUpModule():
    if support.READY:
        support.use_test_database()


@unittest.skipUnless(support.READY, support.SKIP_REASON)
class DatabaseFeatureTests(unittest.TestCase):
    def setUp(self):
        support.empty_all_tables()

    def test_notes_are_created_renamed_listed_and_deleted(self):
        from backend.notes import delete_note, list_notes, save_note, update_note

        first = save_note({"text": "  קורא ספר  ", "source": "Chapter 1"})
        second = save_note({"text": "בית", "title": "House"})
        self.assertEqual(first["title"], "קורא ספר")
        self.assertEqual([note["id"] for note in list_notes()], [second["id"], first["id"]])
        self.assertEqual(update_note(first["id"], {"title": "Reading"})["title"], "Reading")
        self.assertIsNone(update_note(9999, {"title": "x"}))
        marks = [{"start": 0, "end": 4, "color": "red"}]
        self.assertEqual(update_note(first["id"], {"marks": marks})["marks"], marks)
        self.assertEqual(update_note(first["id"], {"title": "Again"})["marks"], marks)  # a rename keeps them
        with self.assertRaises(ValueError):
            update_note(first["id"], {"marks": [{"start": 0, "end": 999, "color": "red"}]})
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
        record_activity({"mode": "read", "seconds": 90, "chars": 1200, "scanned": 300})
        record_activity({"mode": "study", "seconds": 30})
        stats = get_stats(7)
        today = stats["days"][-1]
        self.assertEqual(len(stats["days"]), 7)
        self.assertEqual((today["read_seconds"], today["study_seconds"]), (90, 30))
        self.assertEqual((today["chars_read"], today["chars_scanned"]), (1200, 300))
        self.assertEqual((today["reviews"], today["new_words"]), (1, 1))
        self.assertEqual((stats["streak"], stats["retention"], stats["due"]), (1, 100, 0))

    def test_pages_read_are_set_replaced_cleared_and_shown_in_stats(self):
        from datetime import date, timedelta

        from backend.manual_pages import pages_by_day, set_pages
        from backend.stats import get_stats

        today = date.today().isoformat()
        self.assertEqual(set_pages({"day": today, "pages": 4}), {"day": today, "pages": 4})
        set_pages({"day": today, "pages": 6})
        set_pages({"day": "2026-01-02", "pages": 3})
        self.assertEqual(pages_by_day()["days"], {today: 6, "2026-01-02": 3})
        self.assertEqual(get_stats(7)["days"][-1]["pages"], 6)
        for back in (1, 2):
            set_pages({"day": (date.today() - timedelta(days=back)).isoformat(), "pages": 1})
        self.assertEqual(get_stats(1)["streak"], 3)  # the streak looks back further than the one day shown
        set_pages({"day": today, "pages": 0})
        self.assertNotIn(today, pages_by_day()["days"])

    def test_google_usage_adds_up_per_service_this_month(self):
        from datetime import date

        from backend.database import session_scope
        from backend.usage import month_usage, record_usage

        record_usage("translate", 120)
        record_usage("translate", 30)
        record_usage("tts", 400)
        with session_scope() as session:
            usage = month_usage(session, date.today())
        self.assertEqual((usage["translate"]["used"], usage["tts"]["used"]), (150, 400))
        self.assertEqual(usage["translate"]["limit"], 500_000)


if __name__ == "__main__":
    unittest.main()
