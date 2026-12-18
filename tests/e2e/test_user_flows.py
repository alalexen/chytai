"""End-to-end tests: a real browser (Playwright) against the real app and a test database.

The app starts inside the test. Google services, the HebPipe model and the public translation
fallback are replaced by fixed answers, so the tests need no network and no credentials.
Skipped unless the test database variable is set (see tests/support.py) and Playwright with
Chromium is installed (`pip install playwright && playwright install chromium`).
"""

import json
import threading
import unittest
from http.server import ThreadingHTTPServer

from tests import support

try:
    from playwright.sync_api import expect, sync_playwright
except ImportError:  # the lean CI job and fresh checkouts do not have it
    sync_playwright = None

SENTENCE = "אני קורא ספר טוב בבית הגדול."
CARD = {"word": "ספר", "sentence": SENTENCE, "translations": {"en": "book", "ru": "книга", "uk": "книга"}}
OTHER_CARD = {"word": "בית", "sentence": "בית גדול שלי.", "translations": {"en": "house", "ru": "дом", "uk": "дім"}}


def mymemory(route):
    route.fulfill(json={"responseStatus": 200, "responseData": {"translatedText": "book"}})


def unavailable(route):
    route.fulfill(status=503, json={"error": "off in tests"})


@unittest.skipUnless(support.READY and sync_playwright, support.SKIP_REASON + " and install playwright")
class UserFlowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        support.use_test_database()
        from backend.http_handler import HebrewReaderHandler

        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), HebrewReaderHandler)
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.playwright = sync_playwright().start()
        try:
            cls.browser = cls.playwright.chromium.launch()
        except Exception as error:  # Chromium was not downloaded (playwright install chromium)
            cls.playwright.stop()
            cls.server.shutdown()
            cls.server.server_close()
            raise unittest.SkipTest(f"Chromium is not available: {str(error).splitlines()[0]}") from error

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()
        cls.server.shutdown()
        cls.server.server_close()
        from backend.database import get_engine

        get_engine().dispose()

    def setUp(self):
        support.empty_all_tables()
        self.context = self.browser.new_context(viewport={"width": 1280, "height": 900})
        self.context.route("https://api.mymemory.translated.net/**", mymemory)
        for path in ("translate", "tts", "morphology"):
            self.context.route(f"**/api/{path}", unavailable)
        self.page = self.context.new_page()
        self.problems = []
        self.page.on("pageerror", lambda error: self.problems.append(f"page error: {error}"))
        self.page.on(
            "console",
            lambda message: "Content Security Policy" in message.text and self.problems.append(message.text),
        )
        self.page.on("dialog", lambda dialog: dialog.accept())
        self.page.goto(self.base)

    def tearDown(self):
        self.context.close()
        self.assertEqual(self.problems, [], "script errors or blocked resources")

    # -- helpers ---------------------------------------------------------------------------

    def read(self, text):
        self.page.fill("#pasteText", text)
        self.page.click("#loadPasteButton")
        expect(self.page.locator("#reader")).to_be_visible()

    def go(self, name):
        self.page.click(f"#nav{name}")
        expect(self.page.locator(f'[data-page="{name.lower()}"]')).to_be_visible()

    def post(self, path, payload):
        response = self.page.request.post(self.base + path, data=json.dumps(payload), headers={"Content-Type": "application/json"})
        self.assertTrue(response.ok, response.text())
        return response.json()

    def select_words(self, first, last):
        self.page.evaluate(
            """([first, last]) => {
                const tokens = document.querySelectorAll('.word-token');
                const range = document.createRange();
                range.setStartBefore(tokens[first]);
                range.setEndAfter(tokens[last]);
                const selection = getSelection();
                selection.removeAllRanges();
                selection.addRange(range);
            }""",
            [first, last],
        )

    # -- flows -----------------------------------------------------------------------------

    def test_tapping_a_word_shows_it_with_its_translations(self):
        self.read(SENTENCE)
        self.page.locator(".word-token").nth(2).click()
        expect(self.page.locator("#selectedWord")).to_have_text("ספר")
        expect(self.page.locator("#wordTranslationEn")).to_have_text("book")
        expect(self.page.locator("#selectedSentence")).to_have_text(SENTENCE)

    def saved_cards(self):
        return self.page.request.get(self.base + "/api/flashcards").json()

    def segment_as_prefix_and_base(self):
        """The morphology service splits "בבית" into the prefix and the base word."""
        self.context.route("**/api/morphology", lambda route: route.fulfill(
            json={"word": "בבית", "segments": ["ב", "בית"], "provider": "hebpipe"}))

    def test_a_word_is_saved_in_its_base_form_by_default(self):
        self.segment_as_prefix_and_base()
        self.read(SENTENCE)
        self.page.locator(".word-token").nth(4).click()
        expect(self.page.locator("#saveWordInput")).to_have_value("בית")
        self.page.click("#rememberWordButton")
        expect(self.page.locator("#rememberWordButton")).to_have_text("✓ Saved")
        self.assertEqual([card["word"] for card in self.saved_cards()], ["בית"])

    def test_the_word_and_translation_can_be_changed_before_saving(self):
        self.read(SENTENCE)
        self.page.locator(".word-token").nth(2).click()
        expect(self.page.locator(".save-draft-input[lang=en]")).to_have_value("book")
        self.page.fill(".save-draft-input[lang=en]", "volume")
        self.page.click("#rememberWordButton")
        expect(self.page.locator("#rememberWordButton")).to_have_text("✓ Saved")
        self.assertEqual(self.saved_cards()[0]["translations"]["en"], "volume")

    def test_a_translation_can_be_taken_from_the_sentence(self):
        self.read(SENTENCE)
        self.page.locator(".word-token").nth(2).click()
        self.page.click("#translateSentenceButton")
        expect(self.page.locator("#sentenceTranslationEn")).to_have_text("book")
        self.page.evaluate("getSelection().selectAllChildren(document.getElementById('sentenceTranslationEn'))")
        self.page.locator(".use-selection-button:visible").click()
        self.assertEqual(self.page.locator(".save-draft-input[lang=en]").input_value(), "book")

    def test_a_long_text_is_read_page_by_page(self):
        self.read((SENTENCE + " ") * 90)  # about 540 words
        label = self.page.locator("#readerPageLabel")
        expect(label).to_have_text("Page 1 of 3")
        expect(self.page.locator("#readerPagePrevious")).to_be_disabled()
        self.page.click("#readerPageNext")
        expect(label).to_have_text("Page 2 of 3")
        self.page.click("#readerPageNext")
        expect(self.page.locator("#readerPageNext")).to_be_disabled()

    def test_a_saved_word_can_be_studied_and_rated(self):
        self.read(SENTENCE)
        self.page.locator(".word-token").nth(2).click()
        expect(self.page.locator("#wordTranslationEn")).to_have_text("book")
        self.page.click("#rememberWordButton")
        expect(self.page.locator("#rememberWordButton")).to_have_text("✓ Saved")
        self.go("Saved")
        expect(self.page.locator(".vocab-tile")).to_have_count(1)
        self.page.click("#studySavedButton")
        self.page.click("#studyReveal")
        self.page.click('#studyRatingButtons [data-rating="good"]')
        expect(self.page.locator("#studyComplete")).to_be_visible()
        card = self.page.request.get(self.base + "/api/flashcards").json()[0]
        self.assertEqual((card["word"], card["state"]), ("ספר", "review"))

    def test_a_selected_passage_becomes_a_note_that_can_be_renamed_and_deleted(self):
        self.read(SENTENCE)
        self.select_words(1, 3)
        self.page.click("#saveNoteButton")
        expect(self.page.locator("#saveNoteButton")).to_contain_text("Added to Notes")
        self.go("Notes")
        note = self.page.locator(".note-row")
        expect(note).to_have_count(1)
        expect(note.locator(".note-body")).to_have_text("קורא ספר טוב")
        expect(note.locator(".text-meta")).to_contain_text("Added")
        note.get_by_role("button", name="Rename").click()
        self.page.fill(".rename-title-input", "A good book")
        self.page.keyboard.press("Enter")
        expect(note.locator(".rename-title-text")).to_have_text("A good book")
        self.page.reload()
        self.go("Notes")
        expect(self.page.locator("#notesList .rename-title-text")).to_have_text("A good book")
        self.page.locator("#notesList").get_by_role("button", name="Delete").click()
        expect(self.page.locator("#notesList")).to_contain_text("haven’t added any notes yet")

    def test_words_in_a_note_can_be_underlined_in_colours_and_cleared(self):
        self.read(SENTENCE)
        self.select_words(1, 3)
        self.page.click("#saveNoteButton")
        expect(self.page.locator("#saveNoteButton")).to_contain_text("Added to Notes")
        self.go("Notes")
        body = self.page.locator(".note-body")
        expect(self.page.locator(".mark-toolbar")).to_be_hidden()  # shown only while words are highlighted
        self.page.evaluate("getSelection().selectAllChildren(document.querySelector('.note-body'))")
        expect(self.page.get_by_role("button", name="Remove underline")).to_be_hidden()  # nothing underlined yet
        self.page.get_by_role("button", name="Underline in red").click()
        expect(body.locator(".note-mark.mark-red")).to_have_text("קורא ספר טוב")
        self.page.reload()
        self.go("Notes")
        expect(body.locator(".note-mark.mark-red")).to_have_count(1)
        self.page.evaluate("getSelection().selectAllChildren(document.querySelector('.note-body'))")
        self.page.get_by_role("button", name="Remove underline").click()
        expect(body.locator(".note-mark")).to_have_count(0)

    def test_saved_words_can_be_searched_and_deleted(self):
        self.post("/api/flashcards", CARD)
        self.post("/api/flashcards", OTHER_CARD)
        self.page.reload()
        self.go("Saved")
        expect(self.page.locator(".vocab-tile")).to_have_count(2)
        self.page.fill("#savedSearch", "house")
        expect(self.page.locator(".vocab-tile")).to_have_count(1)
        self.page.locator(".vocab-tile-face").click()
        self.page.get_by_role("button", name="Delete word").click()
        self.page.fill("#savedSearch", "")
        expect(self.page.locator(".vocab-tile")).to_have_count(1)

    def test_selected_saved_words_are_deleted_together(self):
        self.post("/api/flashcards", CARD)
        self.post("/api/flashcards", OTHER_CARD)
        self.page.reload()
        self.go("Saved")
        self.page.locator(".vocab-check").first.check()
        expect(self.page.locator("#savedDeleteSelectedButton")).to_have_text("Delete selected (1)")
        self.page.click("#savedSelectAllButton")
        expect(self.page.locator("#savedDeleteSelectedButton")).to_have_text("Delete selected (2)")
        self.page.click("#savedDeleteSelectedButton")
        expect(self.page.locator("#savedWordsStatus")).to_have_text("")
        expect(self.page.locator(".vocab-tile")).to_have_count(0)

    def test_a_word_can_be_added_by_hand_with_its_translation(self):
        self.go("Saved")
        self.page.locator("#addWordDetails summary").click()
        self.page.fill("#addWordInput", "חלון")
        self.page.click("#addWordButton")
        expect(self.page.locator("#addWordStatus")).to_have_text("Add at least one translation.")
        self.page.locator("#addWordFields input[lang=en]").fill("window")
        self.page.click("#addWordButton")
        expect(self.page.locator("#addWordStatus")).to_have_text("Word added.")
        expect(self.page.locator(".vocab-tile")).to_have_count(1)
        expect(self.page.locator(".vocab-tile .vocab-meaning")).to_have_text("window")
        self.assertEqual(self.saved_cards()[0]["word"], "חלון")

    def test_a_day_in_the_calendar_lists_its_words_and_starts_study(self):
        self.post("/api/flashcards", CARD)
        self.page.reload()
        self.go("Calendar")
        self.page.locator(".calendar-day.is-today").click()
        expect(self.page.locator('[data-page="day"]')).to_be_visible()
        expect(self.page.locator("#dayWordsList .vocab-row")).to_have_count(1)
        self.page.click("#studyDayButton")
        expect(self.page.locator("#studyWord")).to_have_text("ספר")

    def test_texts_can_be_named_saved_and_found_again(self):
        self.read(SENTENCE)
        self.go("Texts")
        row = self.page.locator("#sessionTextsList .text-row")
        expect(row.locator(".text-meta")).to_contain_text("Added")
        row.get_by_role("button", name="Rename").click()
        self.page.fill(".rename-title-input", "My first text")
        self.page.keyboard.press("Enter")
        row.get_by_role("button", name="Save", exact=True).click()
        expect(row.locator(".text-saved-mark")).to_be_visible()
        self.page.reload()
        self.go("Texts")
        expect(self.page.locator("#savedTextsList .rename-title-text")).to_have_text("My first text")

    def test_session_texts_can_be_removed_one_by_one_or_all_at_once(self):
        self.read(SENTENCE)
        self.go("Texts")
        expect(self.page.locator("#sessionTextsList .text-row")).to_have_count(1)
        self.page.locator("#sessionTextsList").get_by_role("button", name="Remove").click()
        expect(self.page.locator("#sessionTextsList .text-row")).to_have_count(0)
        self.page.reload()
        self.read(SENTENCE)
        self.go("Texts")
        self.page.click("#clearSessionTextsButton")
        expect(self.page.locator("#sessionTextsList .text-row")).to_have_count(0)

    def test_trainer_asks_for_the_missing_word_and_grades_the_answer(self):
        self.post("/api/flashcards", CARD)
        self.post("/api/flashcards", OTHER_CARD)
        self.page.reload()
        self.go("Trainer")
        expect(self.page.locator("#trainerClozeInfo")).to_contain_text("2 sentences ready")
        self.page.click("#trainerClozeStart")
        for _ in range(2):
            self.page.locator(".trainer-option").first.click()
            expect(self.page.locator(".trainer-option.is-correct")).to_have_count(1)
            self.page.locator(".trainer-feedback button:last-child").click()
        expect(self.page.locator(".trainer-score")).to_contain_text("correct")
        cards = self.page.request.get(self.base + "/api/flashcards").json()
        self.assertTrue(all(card["state"] in {"review", "learning"} for card in cards))

    def test_progress_shows_what_was_done(self):
        self.post("/api/activity", {"mode": "read", "seconds": 120, "chars": 1500})
        self.go("Progress")
        tiles = self.page.locator("#progressTiles")
        expect(tiles).to_contain_text("2 min")
        expect(tiles).to_contain_text("1,500")
        expect(tiles).to_contain_text("Translated this month")
        expect(tiles).to_contain_text("Voiced this month")

    def test_pages_read_are_typed_in_and_shown_in_progress_and_the_calendar(self):
        self.go("Progress")
        self.page.fill("#pagesCount", "5")
        self.page.click("#savePagesButton")
        expect(self.page.locator("#pagesStatus")).to_contain_text("5 pages")
        expect(self.page.locator("#progressTiles")).to_contain_text("5 pages read")
        self.page.get_by_role("button", name="Pages read", exact=True).click()
        expect(self.page.locator("#progressTotal")).to_contain_text("5 pages")
        self.go("Calendar")
        expect(self.page.locator(".calendar-day.is-today .calendar-day-pages")).to_have_text("5 pages")
        expect(self.page.locator("#calendarMonthlyPages")).to_have_text("5")
        self.go("Progress")
        self.page.fill("#pagesCount", "")
        self.page.click("#savePagesButton")
        expect(self.page.locator("#pagesStatus")).to_have_text("Cleared.")

    def test_settings_open_from_the_top_bar_and_close_with_escape(self):
        self.page.click("#openSettingsButton")
        expect(self.page.locator("#settingsBackdrop")).to_be_visible()
        self.page.keyboard.press("Escape")
        expect(self.page.locator("#settingsBackdrop")).to_be_hidden()


if __name__ == "__main__":
    unittest.main()
