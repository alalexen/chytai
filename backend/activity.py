"""Active time and words read, reported by the browser in small batches."""

from datetime import datetime, timedelta, timezone

from .database import session_scope
from .models import StudySession

MODES = frozenset({"read", "study", "trainer"})
MAX_SECONDS = 3600  # one batch is at most an hour
MAX_WORDS = 200_000
MAX_CHARS = 1_500_000


def validate_activity(payload):
    """Validate one batch: the mode, seconds of active time and words read."""
    mode = payload.get("mode")
    if mode not in MODES:
        raise ValueError("Unknown activity mode.")
    limits = {"seconds": MAX_SECONDS, "words": MAX_WORDS, "chars": MAX_CHARS, "scanned": MAX_CHARS}
    data = {name: payload.get(name, 0) for name in limits}
    for name, value in data.items():
        if type(value) is not int or not 0 <= value <= limits[name]:
            raise ValueError("Invalid activity amount.")
    if not any(data.values()):
        raise ValueError("Nothing to record.")
    return {"mode": mode, **data}


def record_activity(payload):
    """Store a batch that just ended as one activity record."""
    data = validate_activity(payload)
    ended = datetime.now(timezone.utc)
    with session_scope() as session:
        session.add(StudySession(
            mode=data["mode"],
            started_at=ended - timedelta(seconds=data["seconds"]),
            ended_at=ended,
            active_seconds=data["seconds"],
            words_read=data["words"],
            chars_read=data["chars"],
            chars_scanned=data["scanned"],
        ))
    return {"recorded": True}
