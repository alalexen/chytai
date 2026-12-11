"""Progress statistics: daily activity, pages read, reviews, new words and the current streak."""

from collections import defaultdict
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, or_, select

from .database import session_scope
from .models import Card, ManualPages, ReviewEvent, StudySession

MAX_DAYS = 365
RETENTION_DAYS = 30
PASSING_RATINGS = {"good", "easy"}


def day_of(moment):
    """The local calendar day of a stored timestamp."""
    return moment.astimezone().date()


def build_stats(activity, reviews, created, today, days, pages=None):
    """Combine raw rows into per-day figures, a streak and a 30-day retention rate.

    activity: (mode, ended_at, seconds, words, chars_read, chars_scanned); reviews: (reviewed_at, rating); created: [created_at]; pages: {day: pages read, typed in by the user}.
    """
    per_day = defaultdict(lambda: defaultdict(int))
    for mode, ended_at, seconds, words, chars_read, chars_scanned in activity:
        day = per_day[day_of(ended_at)]
        day[f"{mode}_seconds"] += seconds
        day["words_read"] += words
        day["chars_read"] += chars_read
        day["chars_scanned"] += chars_scanned
    for reviewed_at, _rating in reviews:
        per_day[day_of(reviewed_at)]["reviews"] += 1
    for created_at in created:
        per_day[day_of(created_at)]["new_words"] += 1
    for day, count in (pages or {}).items():
        per_day[day]["pages"] = count

    streak = 0
    day = today if today in per_day else today - timedelta(days=1)  # today may still be empty
    while day in per_day:
        streak += 1
        day -= timedelta(days=1)

    cutoff = today - timedelta(days=RETENTION_DAYS - 1)
    recent = [rating for reviewed_at, rating in reviews if day_of(reviewed_at) >= cutoff]
    retention = round(100 * sum(r in PASSING_RATINGS for r in recent) / len(recent)) if recent else None

    fields = ("read_seconds", "study_seconds", "trainer_seconds", "words_read", "chars_read", "chars_scanned", "pages", "reviews", "new_words")
    series = []
    for offset in range(days - 1, -1, -1):
        date = today - timedelta(days=offset)
        series.append({"date": date.isoformat(), **{name: per_day.get(date, {}).get(name, 0) for name in fields}})
    return {"days": series, "streak": streak, "retention": retention}


def get_stats(days=30):
    """Read the last `days` days of progress plus how many cards are due now."""
    days = min(max(days, 1), MAX_DAYS)
    now = datetime.now(timezone.utc)
    today = day_of(now)
    # One year of rows feeds the streak; they are tiny (a record per minute of activity at most).
    since = now - timedelta(days=MAX_DAYS)
    first_day = today - timedelta(days=MAX_DAYS)
    with session_scope() as session:
        activity = session.execute(
            select(
                StudySession.mode, StudySession.ended_at, StudySession.active_seconds,
                StudySession.words_read, StudySession.chars_read, StudySession.chars_scanned,
            )
            .where(StudySession.started_at >= since)
        ).all()
        reviews = session.execute(
            select(ReviewEvent.reviewed_at, ReviewEvent.rating).where(ReviewEvent.reviewed_at >= since)
        ).all()
        created = session.scalars(select(Card.created_at).where(Card.created_at >= since)).all()
        pages = dict(session.execute(select(ManualPages.day, ManualPages.pages).where(ManualPages.day >= first_day)).all())
        due = session.scalar(
            select(func.count()).select_from(Card)
            .where(or_(Card.next_review_at.is_(None), Card.next_review_at <= now))
        )
    return {**build_stats(activity, reviews, created, today, days, pages), "due": due}
