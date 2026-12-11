"""Notes: passages selected while reading."""

from sqlalchemy import select

from .database import delete_by_id, session_scope
from .models import Note
from .titles import auto_title, clean_title

MAX_NOTE_CHARS = 5000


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


def serialize(note):
    """Convert a stored note into the public response shape."""
    return {
        "id": note.id,
        "title": note.title,
        "text": note.body,
        "source": note.source_title,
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


def rename_note(note_id, payload):
    """Give a note a new name; None when it does not exist."""
    title = clean_title(payload.get("title"))
    with session_scope() as session:
        note = session.get(Note, note_id)
        if note is None:
            return None
        note.title = title
        return serialize(note)


def delete_note(note_id):
    """Delete a note by identifier."""
    return delete_by_id(Note, note_id)
