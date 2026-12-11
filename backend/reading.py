"""Reading pages seen for the first time: the basis for "new pages read" per day."""

import re
from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from .database import session_scope
from .models import ReadPage
from .stats import day_of

MAX_PAGES_PER_REQUEST = 50
MAX_AMOUNT = 1_000_000
DIGEST = re.compile(r"[0-9a-f]{64}")


def validate_page(page):
    """Validate one page report: the text's SHA-256, the page number and its size."""
    if not isinstance(page, dict):
        raise ValueError("A page must be an object.")
    digest, index = page.get("hash"), page.get("index")
    if not isinstance(digest, str) or not DIGEST.fullmatch(digest):
        raise ValueError("Invalid text hash.")
    amounts = [page.get(name) for name in ("index", "words", "chars")]
    if any(type(value) is not int or not 0 <= value <= MAX_AMOUNT for value in amounts):
        raise ValueError("Invalid page numbers.")
    return {"text_sha256": digest, "page_index": index, "words": page["words"], "chars": page["chars"]}


def record_pages(payload):
    """Remember pages; a page already read before is ignored. Returns how many were new."""
    pages = payload.get("pages")
    if not isinstance(pages, list) or not 0 < len(pages) <= MAX_PAGES_PER_REQUEST:
        raise ValueError("Expected a list of pages.")
    rows = [validate_page(page) for page in pages]
    with session_scope() as session:
        inserted = session.scalars(
            insert(ReadPage).values(rows)
            .on_conflict_do_nothing(constraint="uq_read_pages_text_page")
            .returning(ReadPage.id)
        ).all()
        return {"new": len(inserted)}


def read_words_by_day():
    """Words on pages read for the first time, per local calendar day."""
    with session_scope() as session:
        rows = session.execute(select(ReadPage.first_read_at, ReadPage.words)).all()
    days = defaultdict(int)
    for moment, words in rows:
        days[day_of(moment).isoformat()] += words
    return {"days": dict(days)}
