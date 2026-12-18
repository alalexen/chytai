"""Progress statistics: daily activity, pages read, reviews, new words and the current streak."""

from collections import defaultdict
from datetime import datetime, timedelta, timezone

from sqlalchemy import Date, cast, func, or_, select, union

from .database import session_scope
from .models import Card, ManualPages, ReviewEvent, StudySession
from .usage import month_usage

MAX_DAYS = 365
RETENTION_DAYS = 30
PASSING_RATINGS = {"good", "easy"}


def day_of(moment):
    """The local calendar day of a stored timestamp."""
    return moment.astimezone().date()


def streak_length(active_days, today):
    """Days in a row with activity, counting back from today (or yesterday while today is still empty)."""
    day = today if today in active_days else today - timedelta(days=1)
    streak = 0
    while day in active_days:
        streak += 1
        day -= timedelta(days=1)
    return streak


def build_stats(activity, reviews, created, today, days, pages=None):
    """Combine raw rows into per-day figures and a 30-day retention rate.

    activity: (mode, ended_at, seconds, chars_read, chars_scanned); reviews: (reviewed_at, rating); created: [created_at]; pages: {day: pages read, typed in by the user}.
    """
    per_day = defaultdict(lambda: defaultdict(int))
    for mode, ended_at, seconds, chars_read, chars_scanned in activity:
        day = per_day[day_of(ended_at)]
        day[f"{mode}_seconds"] += seconds
        day["chars_read"] += chars_read
        day["chars_scanned"] += chars_scanned
    for reviewed_at, _rating in reviews:
        per_day[day_of(reviewed_at)]["reviews"] += 1
    for created_at in created:
        per_day[day_of(created_at)]["new_words"] += 1
    for day, count in (pages or {}).items():
        per_day[day]["pages"] = count

    cutoff = today - timedelta(days=RETENTION_DAYS - 1)
    recent = [rating for reviewed_at, rating in reviews if day_of(reviewed_at) >= cutoff]
    retention = round(100 * sum(r in PASSING_RATINGS for r in recent) / len(recent)) if recent else None

    fields = ("read_seconds", "study_seconds", "trainer_seconds", "chars_read", "chars_scanned", "pages", "reviews", "new_words")
    series = []
    for offset in range(days - 1, -1, -1):
        date = today - timedelta(days=offset)
        series.append({"date": date.isoformat(), **{name: per_day.get(date, {}).get(name, 0) for name in fields}})
    return {"days": series, "retention": retention}


def active_days_since(session, first_day):
    """The calendar days with any activity, found by the database: only distinct dates come back."""
    days = union(
        select(cast(StudySession.ended_at, Date).label("day")).where(StudySession.ended_at >= first_day),
        select(cast(ReviewEvent.reviewed_at, Date)).where(ReviewEvent.reviewed_at >= first_day),
        select(cast(Card.created_at, Date)).where(Card.created_at >= first_day),
        select(ManualPages.day).where(ManualPages.day >= first_day),
    ).subquery()
    return set(session.scalars(select(days.c.day)))


def get_stats(days=30):
    """Read the last `days` days of progress, the streak and how many cards are due now."""
    days = min(max(days, 1), MAX_DAYS)
    now = datetime.now(timezone.utc)
    today = day_of(now)
    # Detailed rows only for the days shown (and the retention window); the streak looks a year back.
    since = now - timedelta(days=max(days, RETENTION_DAYS) + 1)
    with session_scope() as session:
        activity = session.execute(
            select(
                StudySession.mode, StudySession.ended_at, StudySession.active_seconds,
                StudySession.chars_read, StudySession.chars_scanned,
            )
            .where(StudySession.started_at >= since)
        ).all()
        reviews = session.execute(
            select(ReviewEvent.reviewed_at, ReviewEvent.rating).where(ReviewEvent.reviewed_at >= since)
        ).all()
        created = session.scalars(select(Card.created_at).where(Card.created_at >= since)).all()
        pages = dict(session.execute(select(ManualPages.day, ManualPages.pages).where(ManualPages.day >= day_of(since))).all())
        streak = streak_length(active_days_since(session, now - timedelta(days=MAX_DAYS)), today)
        usage = month_usage(session, today)
        due = session.scalar(
            select(func.count()).select_from(Card)
            .where(or_(Card.next_review_at.is_(None), Card.next_review_at <= now))
        )
    return {**build_stats(activity, reviews, created, today, days, pages), "streak": streak, "usage": usage, "due": due}
