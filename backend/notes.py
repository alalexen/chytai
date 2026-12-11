"""Notes: passages selected while reading."""

from sqlalchemy import select

from .database import delete_by_id, session_scope
from .models import Note
from .titles import auto_title, clean_title

MAX_NOTE_CHARS = 5000
MAX_MARKS = 200
MARK_COLORS = {"red", "orange", "green", "blue", "purple"}


def validate_note(payload):
    """Validate a new note: the selected text, an optional name and the text it came from."""
    body = payload.get("text")
    if not isinstance(body, str) or not body.strip() or len(body) > MAX_NOTE_CHARS:
        raise ValueError(f"A note of at most {MAX_NOTE_CHARS} characters is required.")
    body = body.strip()
    title = clean_title(payload["title"]) if payload.get("title") else auto_title(body)
    source = payload.get("source")
    if source is not None and (not isinstance(source, str) or len(source) > 240):
        raise ValueError("Invalid source.")
    return {"title": title, "body": body, "source_title": source or None}


def validate_marks(marks, length):
    """Validate underlined parts of a note body: ranges inside the text, known colours, no overlaps."""
    if not isinstance(marks, list) or len(marks) > MAX_MARKS:
        raise ValueError(f"Marks must be a list of at most {MAX_MARKS} items.")
    cleaned, previous_end = [], 0
    for mark in sorted(marks, key=lambda item: item.get("start", 0) if isinstance(item, dict) else 0):
        if not isinstance(mark, dict) or mark.get("color") not in MARK_COLORS:
            raise ValueError("Each mark needs a start, an end and a known colour.")
        start, end = mark.get("start"), mark.get("end")
        if type(start) is not int or type(end) is not int or not previous_end <= start < end <= length:
            raise ValueError("A mark must lie inside the text and not overlap another.")
        cleaned.append({"start": start, "end": end, "color": mark["color"]})
        previous_end = end
    return cleaned


def serialize(note):
    """Convert a stored note into the public response shape."""
    return {
        "id": note.id,
        "title": note.title,
        "text": note.body,
        "source": note.source_title,
        "marks": note.marks,
        "savedAt": note.created_at.isoformat(),
    }


def list_notes():
    """Read all notes, newest first."""
    with session_scope() as session:
        notes = session.scalars(select(Note).order_by(Note.created_at.desc(), Note.id.desc())).all()
        return [serialize(note) for note in notes]


def save_note(payload):
    """Create a note and return it."""
    data = validate_note(payload)
    with session_scope() as session:
        note = Note(**data)
        session.add(note)
        session.flush()
        session.refresh(note)  # loads created_at set by the database
        return serialize(note)


def update_note(note_id, payload):
    """Rename a note and/or replace its underlines; None when it does not exist."""
    if "title" not in payload and "marks" not in payload:
        raise ValueError("Nothing to update.")
    title = clean_title(payload["title"]) if "title" in payload else None
    with session_scope() as session:
        note = session.get(Note, note_id)
        if note is None:
            return None
        if title is not None:
            note.title = title
        if "marks" in payload:
            note.marks = validate_marks(payload["marks"], len(note.body))
        return serialize(note)


def delete_note(note_id):
    """Delete a note by identifier."""
    return delete_by_id(Note, note_id)
