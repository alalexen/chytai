"""HTTP request handler for Hebrew Reader's local API: routing and response helpers."""

import json
import logging
from http.server import SimpleHTTPRequestHandler
from urllib.parse import parse_qs, urlparse

from sqlalchemy.exc import SQLAlchemyError

from .activity import record_activity
from .flashcards import (
    delete_flashcard,
    import_flashcards,
    list_flashcards,
    save_flashcard,
    rate_flashcard,
)
from .integrations import (
    MAX_OCR_IMAGE_BYTES,
    STATUS_CHECKS,
    analyze_word,
    recognize_image,
    synthesize_speech,
    translate_text,
)
from .notes import delete_note, list_notes, rename_note, save_note
from .reading import read_words_by_day, record_pages
from .stats import get_stats
from .texts import delete_text, list_texts, rename_text, save_text
from .web_security import (
    LOCAL_HOSTNAMES,
    SECURITY_HEADERS,
    hostname_of,
    is_public_path,
    is_record_id,
)

logger = logging.getLogger(__name__)

MAX_JSON_REQUEST_BYTES = 64_000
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


# Cloud and model endpoints, by path: (dependency name, service name, action reading the request).
SERVICE_ROUTES = {
    "/api/tts": ("Google TTS", "Google Text-to-Speech", lambda h: synthesize_speech(h.read_json_payload())),
    "/api/ocr": (
        "Google Vision",
        "Google Vision OCR",
        lambda h: recognize_image(
            h.headers.get("Content-Type", ""), lambda: h.read_request_body(MAX_OCR_IMAGE_BYTES)
        ),
    ),
    "/api/translate": ("Google Translation", "Google Translation", lambda h: translate_text(h.read_json_payload())),
    "/api/morphology": ("HebPipe", "Hebrew morphology analysis", lambda h: analyze_word(h.read_json_payload())),
}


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
        """Add the security headers; static files are revalidated so UI edits show up on reload."""
        if not self._cache_policy_sent:
            self.send_header("Cache-Control", "no-cache")
        self._cache_policy_sent = False
        for name, value in SECURITY_HEADERS.items():
            self.send_header(name, value)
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

    def send_service_result(self, dependency, service, action):
        """Run a cloud or model action: bytes are sent as audio, anything else as JSON."""
        try:
            result = action()
            if isinstance(result, bytes):
                self.send_response(200)
                self.send_header("Content-Type", "audio/mpeg")
                self.send_header("Content-Length", str(len(result)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(result)
            else:
                self.send_json(200, result)
        except ValueError as error:
            self.send_json(400, {"error": str(error)})
        except ImportError:
            self.send_json(503, {"error": f"{dependency} dependency is not installed.", "code": "dependency_missing"})
        except FileNotFoundError:
            self.send_json(503, {"error": f"{dependency} model is not installed.", "code": "model_missing"})
        except Exception as error:
            logger.exception("%s failed", service)
            self.send_json(503, {"error": f"{service} is unavailable.", "code": type(error).__name__})

    def handle_review(self, path):
        """Record a review rating for /api/review/<card id>."""
        try:
            identifier = path.removeprefix("/api/review/")
            if not is_record_id(identifier):
                raise ValueError("Invalid card ID.")
            result = rate_flashcard(int(identifier), self.read_json_payload().get("rating"))
            self.send_json(200 if result else 404, result or {"error": "Card not found."})
        except ValueError as error:
            self.send_json(400, {"error": str(error)})
        except Exception:
            logger.exception("Review rating failed")
            self.send_json(503, {"error": "Review database is unavailable."})

    def do_GET(self):
        """Route read-only HTTP requests to supported endpoints."""
        parsed = urlparse(self.path)
        path = parsed.path

        if path in DB_READ_ROUTES:
            self.send_db_result(*DB_READ_ROUTES[path])
        elif path in STATUS_CHECKS:
            self.send_json(200, STATUS_CHECKS[path]())
        elif path == "/api/stats":
            days = parse_qs(parsed.query).get("days", ["30"])[0]
            if days.isascii() and days.isdecimal():
                self.send_db_result("Progress", get_stats, int(days))
            else:
                self.send_json(400, {"error": "days must be a number."})
        else:
            super().do_GET()

    def do_POST(self):
        """Route write operations to their handlers."""
        path = urlparse(self.path).path

        if path.startswith("/api/review/"):
            self.handle_review(path)
        elif path in DB_WRITE_ROUTES:
            label, action, max_bytes = DB_WRITE_ROUTES[path]
            self.send_db_result(label, lambda: action(self.read_json_payload(max_bytes)))
        elif path in SERVICE_ROUTES:
            dependency, service, action = SERVICE_ROUTES[path]
            self.send_service_result(dependency, service, lambda: action(self))
        else:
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
