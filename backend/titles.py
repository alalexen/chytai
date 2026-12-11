"""Names shared by saved texts and notes."""

MAX_TITLE_CHARS = 240
AUTO_TITLE_CHARS = 80


def auto_title(text):
    """A default name taken from the beginning of the text."""
    return " ".join(text.split())[:AUTO_TITLE_CHARS]


def clean_title(value):
    """A name typed by the user: trimmed, never empty, at most MAX_TITLE_CHARS long."""
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > MAX_TITLE_CHARS:
        raise ValueError(f"A name of 1 to {MAX_TITLE_CHARS} characters is required.")
    return " ".join(value.split())
