"""Saved reading texts with the sentence translations made while reading them."""

from sqlalchemy import select

from .database import delete_by_id, retry_on_conflict, session_scope
from .models import TRANSLATION_LANGUAGES, ReadingText
from .repositories.learning_repository import create_text, get_text_by_original
from .titles import auto_title, clean_title

MAX_TEXT_CHARS = 100_000
MAX_TRANSLATED_SENTENCES = 2000


def validate_text(payload):
    """Validate a saved-text payload: the text and its sentence translations."""
    if not isinstance(payload, dict):
        raise ValueError("Text must be an object.")
    text = payload.get("text")
    if not isinstance(text, str) or not text.strip() or len(text) > MAX_TEXT_CHARS:
        raise ValueError(f"A text of at most {MAX_TEXT_CHARS} characters is required.")
    translations = payload.get("translations", {})
    if not isinstance(translations, dict) or len(translations) > MAX_TRANSLATED_SENTENCES:
        raise ValueError("Invalid translations.")
    cleaned = {}
    for sentence, by_language in translations.items():
        if not isinstance(sentence, str) or len(sentence) > 10_000 or not isinstance(by_language, dict):
            raise ValueError("Invalid sentence translation.")
        cleaned[sentence] = {
            code: value
            for code, value in by_language.items()
            if code in TRANSLATION_LANGUAGES and isinstance(value, str) and len(value) <= 10_000
        }
    text = text.strip()
    title = clean_title(payload["title"]) if payload.get("title") else auto_title(text)
    return {"text": text, "title": title, "translations": cleaned}


def serialize(item):
    """Convert a stored text into the public response shape."""
    return {
        "id": item.id,
        "title": item.title,
        "savedAt": item.created_at.isoformat() if item.created_at else None,
        "text": item.edited_text or item.original_text,
        "translations": (item.extra or {}).get("translations", {}),
    }


def list_texts():
    """Read all saved texts, most recently updated first."""
    with session_scope() as session:
        items = session.scalars(
            select(ReadingText).order_by(ReadingText.updated_at.desc(), ReadingText.id.desc())
        ).all()
        return [serialize(item) for item in items]


def save_text(payload):
    """Create a saved text, or merge translations into the one with the same content."""
    data = validate_text(payload)

    def save():
        with session_scope() as session:
            item = get_text_by_original(session, data["text"]) or create_text(
                session, title=data["title"], kind="pasted", original_text=data["text"]
            )
            if payload.get("title"):  # a name given by the user wins over the automatic one
                item.title = data["title"]
            # Reassign (not mutate) so SQLAlchemy notices the JSON change.
            merged = {**(item.extra or {}).get("translations", {}), **data["translations"]}
            item.extra = {**(item.extra or {}), "translations": merged}
            session.flush()
            return serialize(item)

    # Two simultaneous saves of the same text: the loser retries and finds the winner's row.
    return retry_on_conflict(save)


def rename_text(text_id, payload):
    """Give a saved text a new name; None when it does not exist."""
    title = clean_title(payload.get("title"))
    with session_scope() as session:
        item = session.get(ReadingText, text_id)
        if item is None:
            return None
        item.title = title
        return serialize(item)


def delete_text(text_id):
    """Delete a saved text by identifier."""
    return delete_by_id(ReadingText, text_id)
