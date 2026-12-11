#!/usr/bin/env python3
"""Take the README screenshots with invented demo data.

The real server only serves the web app here; every /api/ answer is made up in this file, so
no personal words, texts or statistics can end up in an image. Needs Playwright with Chromium
(pip install -r requirements-dev.txt && playwright install chromium).

    python scripts/take_screenshots.py
"""

from __future__ import annotations

import json
import sys
import threading
from datetime import datetime, timedelta, timezone
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

PROJECT_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_ROOT))

from playwright.sync_api import sync_playwright  # noqa: E402

from backend.http_handler import HebrewReaderHandler  # noqa: E402

OUTPUT = PROJECT_ROOT / "docs" / "screenshots"
TEXT = (
    "בראשית ברא אלהים את השמים ואת הארץ. והארץ היתה תהו ובהו וחשך על פני תהום ורוח אלהים "
    "מרחפת על פני המים. ויאמר אלהים יהי אור ויהי אור."  # Genesis 1:1-3, public domain
)
WORDS = [
    ("בראשית", "in the beginning", "в начале", "на початку"),
    ("אלהים", "God", "Бог", "Бог"),
    ("השמים", "the sky", "небо", "небо"),
    ("הארץ", "the earth", "земля", "земля"),
    ("תהו", "formless", "пустота", "порожнеча"),
    ("חשך", "darkness", "тьма", "темрява"),
    ("מים", "water", "вода", "вода"),
    ("אור", "light", "свет", "світло"),
    ("רוח", "spirit, wind", "дух, ветер", "дух, вітер"),
    ("יום", "day", "день", "день"),
    ("ערב", "evening", "вечер", "вечір"),
    ("בקר", "morning", "утро", "ранок"),
]
SENTENCES = [
    "ויאמר אלהים יהי אור ויהי אור.", "ורוח אלהים מרחפת על פני המים.", "וחשך על פני תהום.",
    "ויהי ערב ויהי בקר יום אחד.", "בראשית ברא אלהים את השמים ואת הארץ.",
]


def iso(days_ago, hour=12):
    moment = datetime.now(timezone.utc).replace(hour=hour, minute=0, second=0, microsecond=0)
    return (moment - timedelta(days=days_ago)).isoformat()


def demo_cards():
    return [
        {
            "id": index + 1, "word": word, "sentence": SENTENCES[index % len(SENTENCES)],
            "translations": {"en": en, "ru": ru, "uk": uk}, "savedAt": iso(index // 3),
            "state": "review" if index % 3 else "new", "nextReviewAt": None if index % 3 == 0 else iso(-index),
        }
        for index, (word, en, ru, uk) in enumerate(WORDS)
    ]


def demo_stats(days):
    series = []
    for offset in range(days - 1, -1, -1):
        day = (datetime.now() - timedelta(days=offset)).date().isoformat()
        wave = (offset * 7) % 11
        series.append({
            "date": day, "read_seconds": wave * 150, "study_seconds": (wave % 4) * 100,
            "trainer_seconds": (wave % 3) * 70, "words_read": wave * 90, "chars_read": wave * 480,
            "chars_scanned": (wave % 2) * 1500, "reviews": wave * 3, "new_words": wave % 5,
        })
    return {"days": series, "streak": 12, "retention": 87, "due": 5}


NOTES = [
    {"id": 2, "title": "God said, let there be light", "text": "ויאמר אלהים יהי אור ויהי אור", "source": "Genesis 1", "savedAt": iso(0)},
    {"id": 1, "title": "Formless and void", "text": "והארץ היתה תהו ובהו", "source": "Genesis 1", "savedAt": iso(2)},
]


def answer(route):
    """Made-up answers for every API call the screens make."""
    request = route.request
    url = urlparse(request.url)
    path = url.path
    if path == "/api/flashcards":
        return route.fulfill(json=demo_cards())
    if path == "/api/stats":
        return route.fulfill(json=demo_stats(int(parse_qs(url.query).get("days", ["30"])[0])))
    if path == "/api/notes":
        return route.fulfill(json=NOTES)
    if path == "/api/read-pages" and request.method == "GET":
        return route.fulfill(json={"days": {iso(i)[:10]: 250 * (1 + i % 3) for i in range(0, 20, 2)}})
    if path == "/api/translate":
        target = json.loads(request.post_data or "{}").get("target")
        return route.fulfill(json={"text": {"en": "and the earth", "ru": "и земля", "uk": "і земля"}.get(target, ""), "provider": "google-nmt"})
    if path == "/api/morphology":
        return route.fulfill(json={"word": "והארץ", "segments": ["ו", "ה", "ארץ"], "provider": "hebpipe"})
    if path in {"/api/texts", "/api/tts/status"}:
        return route.fulfill(json=[] if path == "/api/texts" else {"available": False})
    if path.startswith("/api/") and request.method == "POST":
        return route.fulfill(json={})
    return route.fulfill(status=503, json={"error": "not part of the demo"})


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer(("127.0.0.1", 0), HebrewReaderHandler)
    base = f"http://127.0.0.1:{server.server_address[1]}"
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        for theme in ("light", "dark"):
            context = browser.new_context(viewport={"width": 1280, "height": 800}, device_scale_factor=1)
            context.add_init_script(
                "localStorage.setItem('hebrewReaderSettings', JSON.stringify({theme: '%s', translationLanguages: ['en','ru','uk']}))" % theme
            )
            context.route("**/api/**", answer)
            page = context.new_page()
            page.goto(base)

            def shot(name):
                page.screenshot(path=str(OUTPUT / f"{name}-{theme}.png"))

            page.fill("#pasteText", TEXT)
            page.click("#loadPasteButton")
            page.locator(".word-token", has_text="והארץ").first.click()
            page.wait_for_selector("#wordTranslationEn:has-text('and the earth')")
            shot("read")
            for nav, name in (("Saved", "saved-words"), ("Notes", "notes"), ("Calendar", "calendar"), ("Progress", "progress")):
                page.click(f"#nav{nav}")
                page.wait_for_timeout(500)
                shot(name)
            page.click("#navTrainer")
            page.click("#trainerClozeStart")
            page.wait_for_selector(".trainer-option")
            shot("trainer")
            context.close()
        browser.close()
    server.shutdown()
    print(f"Screenshots saved in {OUTPUT}")


if __name__ == "__main__":
    main()
