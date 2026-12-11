"""HTTP request handler for Hebrew Reader's local API."""

import json
import logging
import math
from http.server import SimpleHTTPRequestHandler
from urllib.parse import parse_qs, unquote, urlparse

from sqlalchemy.exc import SQLAlchemyError

from .activity import record_activity
from .database import check_database_connection
from .flashcards import (
    delete_flashcard,
    import_flashcards,
    list_flashcards,
    save_flashcard,
    rate_flashcard,
)
from .google_cloud import (
    GOOGLE_HEBREW_VOICES,
    get_google_translate_client,
    get_google_tts_client,
    get_google_vision_client,
)
from .models import TRANSLATION_LANGUAGES
from .morphology import analyze_hebrew_word, check_hebpipe_runtime
from .notes import delete_note, list_notes, rename_note, save_note
from .reading import read_words_by_day, record_pages
from .stats import get_stats
from .texts import delete_text, list_texts, rename_text, save_text

logger = logging.getLogger(__name__)

MAX_JSON_REQUEST_BYTES = 64_000
MAX_OCR_IMAGE_BYTES = 15_000_000
MAX_TRANSLATE_CHARS = 5_000
MAX_TTS_CHARS = 4_000

# Only the web app itself is served; the project root also holds .env, .git and the backend.
PUBLIC_FILES = {"index.html", "app.js", "styles.css"}
PUBLIC_DIRS = {"styles", "ui", "services", "utils"}
PUBLIC_EXTENSIONS = {".html", ".js", ".css", ".webp", ".png", ".svg", ".ico"}
LOCAL_HOSTNAMES = {"127.0.0.1", "localhost", "::1"}
BULK_JSON_BYTES = 2_000_000

# Database-backed JSON endpoints, by path: (label for error messages, action[, request size limit]).
DB_READ_ROUTES = {
    "/api/texts": ("Saved texts", list_texts),
    "/api/flashcards": ("Flashcards", list_flashcards),
    "/api/notes": ("Notes", list_notes),
    "/api/read-pages": ("Progress", read_words_by_day),
}
DB_WRITE_ROUTES = {
    "/api/texts": ("Saved texts", save_text, BULK_JSON_BYTES),
    "/api/flashcards": ("Flashcards", save_flashcard, MAX_JSON_REQUEST_BYTES),
    "/api/flashcards/import": ("Flashcards", import_flashcards, BULK_JSON_BYTES),
    "/api/notes": ("Notes", save_note, MAX_JSON_REQUEST_BYTES),
    "/api/read-pages": ("Progress", record_pages, MAX_JSON_REQUEST_BYTES),
    "/api/activity": ("Progress", record_activity, MAX_JSON_REQUEST_BYTES),
}
# Records addressed by ID, by URL prefix: (label, delete action, rename action or None).
ITEM_ROUTES = {
    "/api/texts/": ("Saved texts", delete_text, rename_text),
    "/api/notes/": ("Notes", delete_note, rename_note),
    "/api/flashcards/": ("Flashcards", delete_flashcard, None),
}


def find_item_route(path):
    """Match /api/<kind>/<id>: returns (label, id text, delete action, rename action) or None."""
    for prefix, (label, delete, rename) in ITEM_ROUTES.items():
        if path.startswith(prefix):
            return label, path.removeprefix(prefix), delete, rename
    return None


def is_public_path(url_path):
    """Return True when a URL path points to a file of the web app."""
    parts = [part for part in unquote(url_path).split("/") if part]
    if not parts:
        return True  # the root serves index.html
    if any(part in {".", ".."} or part.startswith(".") or "\\" in part or "\0" in part for part in parts):
        return False
    name = parts[-1]
    if not any(name.endswith(extension) for extension in PUBLIC_EXTENSIONS):
        return False
    return (len(parts) == 1 and name in PUBLIC_FILES) or parts[0] in PUBLIC_DIRS


def is_record_id(value):
    """True for a plain positive integer that fits a database ID."""
    return value.isdecimal() and value.isascii() and len(value) <= 18


def hostname_of(value):
    """Extract the host name from a Host header or an Origin URL ('' when it looks forged)."""
    if "@" in value or "\\" in value:
        return ""  # userinfo or backslash tricks are never sent by a real browser
    return urlparse(value if "//" in value else f"//{value}").hostname


class HebrewReaderHandler(SimpleHTTPRequestHandler):
    # Without a timeout a stalled client would hold its thread forever.
    timeout = 30
    _cache_policy_sent = False

    def request_is_local(self):
        """Reject DNS-rebinding and cross-site requests: Host and Origin must be loopback."""
        host = hostname_of(self.headers.get("Host", ""))
        origin = self.headers.get("Origin")
        return host in LOCAL_HOSTNAMES and (origin is None or hostname_of(origin) in LOCAL_HOSTNAMES)

    def send_head(self):
        """Serve only the web app's files, for both GET and HEAD."""
        if not is_public_path(urlparse(self.path).path):
            self.send_error(404)
            return None
        return super().send_head()

    def list_directory(self, path):
        """Never list directories."""
        self.send_error(404)
        return None

    def parse_request(self):
        """Refuse requests whose Host or Origin is not this machine (DNS rebinding, other sites)."""
        if not super().parse_request():
            return False
        if self.request_is_local():
            return True
        self.send_json(403, {"error": "Forbidden."})
        return False

    def send_header(self, keyword, value):
        if keyword.lower() == "cache-control":
            self._cache_policy_sent = True
        super().send_header(keyword, value)

    def end_headers(self):
        """Revalidate static files on every load so UI edits show up without a hard refresh."""
        if not self._cache_policy_sent:
            self.send_header("Cache-Control", "no-cache")
        self._cache_policy_sent = False
        super().end_headers()

    def send_db_result(self, label, action, *args):
        """Run a database action: 400 for invalid input, 503 when the database fails."""
        try:
            self.send_json(200, action(*args))
        except ValueError as error:  # includes JSONDecodeError
            self.send_json(400, {"error": str(error)})
        except (SQLAlchemyError, OSError):
            logger.exception("%s request failed", label)
            self.send_json(503, {"error": f"{label} database is unavailable."})
        except Exception:
            logger.exception("%s request crashed", label)
            self.send_json(500, {"error": "Unexpected server error."})

    def send_delete_result(self, label, action, identifier):
        """Delete by numeric ID: 200 when deleted, 404 when missing."""
        try:
            if not is_record_id(identifier):
                raise ValueError("Invalid ID.")
            deleted = action(int(identifier))
            self.send_json(200 if deleted else 404, {"deleted": deleted})
        except ValueError as error:
            self.send_json(400, {"error": str(error)})
        except Exception:
            logger.exception("%s delete failed", label)
            self.send_json(503, {"error": f"{label} database is unavailable."})

    def send_rename_result(self, label, action, identifier):
        """Rename by numeric ID with a JSON body: 404 when the record does not exist."""
        try:
            if not is_record_id(identifier):
                raise ValueError("Invalid ID.")
            result = action(int(identifier), self.read_json_payload())
            self.send_json(200 if result else 404, result or {"error": "Not found."})
        except ValueError as error:
            self.send_json(400, {"error": str(error)})
        except Exception:
            logger.exception("%s rename failed", label)
            self.send_json(503, {"error": f"{label} database is unavailable."})

    def send_json(self, status, payload):
        """Send a JSON response with the requested HTTP status."""
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def read_request_body(self, max_bytes):
        """Read and validate a request body against a strict size limit."""
        content_length = int(self.headers.get("Content-Length", "0"))

        if content_length <= 0 or content_length > max_bytes:
            raise ValueError("Invalid request size.")

        return self.rfile.read(content_length)

    def read_json_payload(self, max_bytes=MAX_JSON_REQUEST_BYTES):
        """Read a small UTF-8 JSON object; the content type blocks cross-site form posts."""
        if not self.headers.get("Content-Type", "").startswith("application/json"):
            raise ValueError("Content-Type must be application/json.")
        payload = json.loads(self.read_request_body(max_bytes).decode("utf-8"))
        if not isinstance(payload, dict):
            raise ValueError("A JSON object is required.")
        return payload

    def send_cloud_status(self, provider, client_factory, extra=None):
        """Return a consistent availability response for optional Google services."""
        try:
            client_factory()
            payload = {
                "available": True,
                "provider": provider,
            }
            if extra:
                payload.update(extra)
            self.send_json(200, payload)
        except ImportError:
            self.send_json(
                200,
                {
                    "available": False,
                    "provider": provider,
                    "reason": "dependency_missing",
                },
            )
        except Exception as error:
            self.send_json(
                200,
                {
                    "available": False,
                    "provider": provider,
                    "reason": "credentials_missing",
                    "detail": type(error).__name__,
                },
            )

    def do_GET(self):
        """Route read-only HTTP requests to supported endpoints."""
        path = urlparse(self.path).path

        if path in DB_READ_ROUTES:
            self.send_db_result(*DB_READ_ROUTES[path])
            return

        if path == "/api/stats":
            days = parse_qs(urlparse(self.path).query).get("days", ["30"])[0]
            if not (days.isascii() and days.isdecimal()):
                self.send_json(400, {"error": "days must be a number."})
                return
            self.send_db_result("Progress", get_stats, int(days))
            return

        if path == "/api/database/status":
            try:
                self.send_json(200, check_database_connection())
            except Exception as error:
                self.send_json(
                    200,
                    {
                        "available": False,
                        "provider": "postgresql",
                        "reason": "unavailable",
                        "detail": type(error).__name__,
                    },
                )
            return

        if path == "/api/tts/status":
            self.send_cloud_status(
                "google",
                get_google_tts_client,
                {"voices": sorted(GOOGLE_HEBREW_VOICES)},
            )
            return

        if path == "/api/translate/status":
            self.send_cloud_status(
                "google-nmt",
                get_google_translate_client,
            )
            return

        if path == "/api/ocr/status":
            self.send_cloud_status(
                "google-vision",
                get_google_vision_client,
            )
            return

        if path == "/api/morphology/status":
            try:
                self.send_json(200, check_hebpipe_runtime())
            except ImportError:
                self.send_json(
                    200,
                    {
                        "available": False,
                        "provider": "hebpipe",
                        "reason": "dependency_missing",
                    },
                )
            except Exception as error:
                logger.exception("HebPipe status check failed")
                self.send_json(
                    200,
                    {
                        "available": False,
                        "provider": "hebpipe",
                        "reason": "runtime_error",
                        "detail": type(error).__name__,
                    },
                )
            return

        super().do_GET()

    def do_POST(self):
        """Route authenticated local write operations to their handlers."""
        path = urlparse(self.path).path

        if path.startswith("/api/review/"):
            try:
                identifier = path.removeprefix("/api/review/")
                if not is_record_id(identifier):
                    raise ValueError("Invalid card ID.")
                payload = self.read_json_payload()
                result = rate_flashcard(int(identifier), payload.get("rating"))
                self.send_json(200 if result else 404, result or {"error": "Card not found."})
            except ValueError as error:
                self.send_json(400, {"error": str(error)})
            except Exception:
                logger.exception("Review rating failed")
                self.send_json(503, {"error": "Review database is unavailable."})
            return

        if path in DB_WRITE_ROUTES:
            label, action, max_bytes = DB_WRITE_ROUTES[path]
            self.send_db_result(label, lambda: action(self.read_json_payload(max_bytes)))
            return

        if path == "/api/tts":
            self.handle_tts()
            return

        if path == "/api/ocr":
            self.handle_ocr()
            return

        if path == "/api/translate":
            self.handle_translate()
            return

        if path == "/api/morphology":
            self.handle_morphology()
            return

        self.send_error(404)

    def do_PATCH(self):
        """Rename a saved text or a note."""
        route = find_item_route(urlparse(self.path).path)
        if route and route[3]:
            label, identifier, _delete, rename = route
            self.send_rename_result(label, rename, identifier)
        else:
            self.send_error(404)

    def do_DELETE(self):
        """Delete a saved card, saved text or note through the local API."""
        route = find_item_route(urlparse(self.path).path)
        if route:
            label, identifier, delete, _rename = route
            self.send_delete_result(label, delete, identifier)
        else:
            self.send_error(404)

    def handle_tts(self):
        """Generate Hebrew speech from the configured service."""
        try:
            payload = self.read_json_payload()
            text = str(payload.get("text", "")).strip()
            voice_name = str(payload.get("voice", "he-IL-Wavenet-A"))
            try:
                speaking_rate = float(payload.get("rate", 1))
            except (TypeError, ValueError):
                raise ValueError("Invalid speaking rate.") from None

            if not text:
                raise ValueError("Text is required.")

            if len(text) > MAX_TTS_CHARS:
                raise ValueError("Text chunk is too long.")

            if not math.isfinite(speaking_rate):
                raise ValueError("Invalid speaking rate.")

            if voice_name not in GOOGLE_HEBREW_VOICES:
                raise ValueError("Unsupported Hebrew voice.")

            speaking_rate = min(max(speaking_rate, 0.5), 2.0)

            client, texttospeech = get_google_tts_client()

            response = client.synthesize_speech(
                input=texttospeech.SynthesisInput(text=text),
                voice=texttospeech.VoiceSelectionParams(
                    language_code="he-IL",
                    name=voice_name,
                ),
                audio_config=texttospeech.AudioConfig(
                    audio_encoding=texttospeech.AudioEncoding.MP3,
                    speaking_rate=speaking_rate,
                    pitch=0.0,
                ),
            )

            audio = response.audio_content
            self.send_response(200)
            self.send_header("Content-Type", "audio/mpeg")
            self.send_header("Content-Length", str(len(audio)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(audio)
        except ValueError as error:
            self.send_json(400, {"error": str(error)})
        except ImportError:
            self.send_json(
                503,
                {
                    "error": "Google TTS dependency is not installed.",
                    "code": "dependency_missing",
                },
            )
        except Exception as error:
            logger.exception("Google TTS failed")
            self.send_json(
                503,
                {
                    "error": "Google Text-to-Speech is unavailable.",
                    "code": type(error).__name__,
                },
            )

    def handle_ocr(self):
        """Extract Hebrew text from a submitted image."""
        try:
            content_type = self.headers.get("Content-Type", "")
            if not content_type.startswith("image/"):
                raise ValueError("An image is required.")

            image_bytes = self.read_request_body(MAX_OCR_IMAGE_BYTES)
            client, vision = get_google_vision_client()

            response = client.document_text_detection(
                image=vision.Image(content=image_bytes),
                image_context=vision.ImageContext(language_hints=["he"]),
            )

            if response.error.message:
                raise RuntimeError(response.error.message)

            text = (response.full_text_annotation.text or "").strip()
            self.send_json(
                200,
                {
                    "text": text,
                    "provider": "google-vision",
                },
            )
        except ValueError as error:
            self.send_json(400, {"error": str(error)})
        except ImportError:
            self.send_json(
                503,
                {
                    "error": "Google Vision dependency is not installed.",
                    "code": "dependency_missing",
                },
            )
        except Exception as error:
            logger.exception("Google Vision OCR failed")
            self.send_json(
                503,
                {
                    "error": "Google Vision OCR is unavailable.",
                    "code": type(error).__name__,
                },
            )

    def handle_translate(self):
        """Translate requested text into the enabled languages."""
        try:
            payload = self.read_json_payload()
            text = str(payload.get("text", "")).strip()
            target_language = str(payload.get("target", "")).strip().lower()

            if not text:
                raise ValueError("Text is required.")

            if len(text) > MAX_TRANSLATE_CHARS:
                raise ValueError("Text is too long to translate.")

            if target_language not in TRANSLATION_LANGUAGES:
                raise ValueError("Unsupported target language.")

            client = get_google_translate_client()
            result = client.translate(
                text,
                source_language="he",
                target_language=target_language,
                format_="text",
            )

            translated_text = str(result.get("translatedText", "")).strip()
            if not translated_text:
                raise RuntimeError("Google Translation returned no text.")

            self.send_json(
                200,
                {
                    "text": translated_text,
                    "provider": "google-nmt",
                },
            )
        except ValueError as error:
            self.send_json(400, {"error": str(error)})
        except ImportError:
            self.send_json(
                503,
                {
                    "error": "Google Translation dependency is not installed.",
                    "code": "dependency_missing",
                },
            )
        except Exception as error:
            logger.exception("Google Translation failed")
            self.send_json(
                503,
                {
                    "error": "Google Translation is unavailable.",
                    "code": type(error).__name__,
                },
            )

    def handle_morphology(self):
        """Analyze one selected Hebrew word with the local HebPipe model."""
        try:
            payload = self.read_json_payload()
            word = str(payload.get("word", "")).strip()

            if not word:
                raise ValueError("Word is required.")

            if len(word) > 100:
                raise ValueError("Word is too long.")

            segments = analyze_hebrew_word(word)

            self.send_json(
                200,
                {
                    "word": word,
                    "segments": segments,
                    "provider": "hebpipe",
                },
            )
        except ValueError as error:
            self.send_json(400, {"error": str(error)})
        except ImportError:
            self.send_json(
                503,
                {
                    "error": "HebPipe dependency is not installed.",
                    "code": "dependency_missing",
                },
            )
        except FileNotFoundError:
            self.send_json(
                503,
                {
                    "error": "HebPipe Hebrew model is not installed.",
                    "code": "model_missing",
                },
            )
        except Exception as error:
            logger.exception("HebPipe morphology failed")
            self.send_json(
                503,
                {
                    "error": "Hebrew morphology analysis is unavailable.",
                    "code": type(error).__name__,
                },
            )

