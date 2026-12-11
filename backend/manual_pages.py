"""Pages read per day, typed in by the user (a page count cannot be measured reliably)."""

from datetime import date, timedelta

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert

from .database import session_scope
from .models import ManualPages

MAX_PAGES = 1000


def validate_entry(payload):
    """Validate a day (not in the future) and a page count; returns (day, pages)."""
    if not isinstance(payload, dict):
        raise ValueError("Expected an object.")
    try:
        day = date.fromisoformat(payload.get("day"))
    except (TypeError, ValueError):
        raise ValueError("A day like 2026-12-11 is required.") from None
    pages = payload.get("pages")
    if type(pages) is not int or not 0 <= pages <= MAX_PAGES:
        raise ValueError(f"Pages must be a whole number from 0 to {MAX_PAGES}.")
    if day > date.today() + timedelta(days=1):  # a day of slack for time zones
        raise ValueError("The day cannot be in the future.")
    return day, pages


def set_pages(payload):
    """Store the pages read on a day; 0 clears the day. Returns the saved entry."""
    day, pages = validate_entry(payload)
    with session_scope() as session:
        if pages:
            session.execute(
                insert(ManualPages).values(day=day, pages=pages)
                .on_conflict_do_update(index_elements=[ManualPages.day], set_={"pages": pages})
            )
        else:
            session.execute(delete(ManualPages).where(ManualPages.day == day))
    return {"day": day.isoformat(), "pages": pages}


def pages_by_day():
    """All entered days: {"days": {"2026-12-11": 5}}."""
    with session_scope() as session:
        rows = session.execute(select(ManualPages.day, ManualPages.pages)).all()
    return {"days": {day.isoformat(): pages for day, pages in rows}}
