"""Which URLs may be served and which requests are accepted (pure functions, easy to test)."""

from urllib.parse import unquote, urlparse

# Only the web app itself is served; the project root also holds .env, .git and the backend.
PUBLIC_FILES = {"index.html", "app.js", "styles.css", "theme-init.js"}
PUBLIC_DIRS = {"styles", "ui", "services", "utils"}
PUBLIC_EXTENSIONS = {".html", ".js", ".css", ".webp", ".png", ".svg", ".ico"}
LOCAL_HOSTNAMES = {"127.0.0.1", "localhost", "::1"}

# What the page may load. Everything is served from this server except Tesseract.js and its
# language data (jsDelivr, pinned with an integrity hash) and the MyMemory translation fallback.
CONTENT_SECURITY_POLICY = "; ".join([
    "default-src 'self'",
    "script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'",
    "worker-src 'self' blob:",
    "connect-src 'self' https://api.mymemory.translated.net https://cdn.jsdelivr.net https://tessdata.projectnaptha.com",
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    "style-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
])
SECURITY_HEADERS = {
    "Content-Security-Policy": CONTENT_SECURITY_POLICY,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}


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
