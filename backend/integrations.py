"""Actions behind the cloud and model endpoints.

Each action checks its input, calls the service and returns plain data. It raises
ValueError for bad input and lets ImportError and service errors reach the HTTP layer,
which turns them into responses (see HebrewReaderHandler.send_service_result).
"""

import math

from .database import check_database_connection
from .google_cloud import (
    GOOGLE_HEBREW_VOICES,
    get_google_translate_client,
    get_google_tts_client,
    get_google_vision_client,
)
from .models import TRANSLATION_LANGUAGES
from .morphology import analyze_hebrew_word, check_hebpipe_runtime
from .usage import record_usage

MAX_OCR_IMAGE_BYTES = 15_000_000
MAX_TRANSLATE_CHARS = 5_000
MAX_TTS_CHARS = 4_000
MAX_WORD_CHARS = 100


def synthesize_speech(payload):
    """Hebrew speech for a text chunk, as MP3 bytes."""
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

    client, texttospeech = get_google_tts_client()
    response = client.synthesize_speech(
        input=texttospeech.SynthesisInput(text=text),
        voice=texttospeech.VoiceSelectionParams(language_code="he-IL", name=voice_name),
        audio_config=texttospeech.AudioConfig(
            audio_encoding=texttospeech.AudioEncoding.MP3,
            speaking_rate=min(max(speaking_rate, 0.5), 2.0),
            pitch=0.0,
        ),
    )
    record_usage("tts", len(text))
    return response.audio_content


def recognize_image(content_type, read_image):
    """Hebrew text of an uploaded image; `read_image()` reads the body only after the type is checked."""
    if not content_type.startswith("image/"):
        raise ValueError("An image is required.")

    client, vision = get_google_vision_client()
    response = client.document_text_detection(
        image=vision.Image(content=read_image()),
        image_context=vision.ImageContext(language_hints=["he"]),
    )
    if response.error.message:
        raise RuntimeError(response.error.message)
    return {"text": (response.full_text_annotation.text or "").strip(), "provider": "google-vision"}


def translate_text(payload):
    """Translate Hebrew text into one of the supported languages."""
    text = str(payload.get("text", "")).strip()
    target_language = str(payload.get("target", "")).strip().lower()

    if not text:
        raise ValueError("Text is required.")
    if len(text) > MAX_TRANSLATE_CHARS:
        raise ValueError("Text is too long to translate.")
    if target_language not in TRANSLATION_LANGUAGES:
        raise ValueError("Unsupported target language.")

    result = get_google_translate_client().translate(
        text, source_language="he", target_language=target_language, format_="text"
    )
    translated = str(result.get("translatedText", "")).strip()
    if not translated:
        raise RuntimeError("Google Translation returned no text.")
    record_usage("translate", len(text))
    return {"text": translated, "provider": "google-nmt"}


def analyze_word(payload):
    """Split one Hebrew word into prefixes and base with the local HebPipe model."""
    word = str(payload.get("word", "")).strip()
    if not word:
        raise ValueError("Word is required.")
    if len(word) > MAX_WORD_CHARS:
        raise ValueError("Word is too long.")
    return {"word": word, "segments": analyze_hebrew_word(word), "provider": "hebpipe"}


def service_status(provider, client_factory, extra=None):
    """Whether an optional Google service can be used right now."""
    try:
        client_factory()
    except ImportError:
        return {"available": False, "provider": provider, "reason": "dependency_missing"}
    except Exception as error:
        return {
            "available": False,
            "provider": provider,
            "reason": "credentials_missing",
            "detail": type(error).__name__,
        }
    return {"available": True, "provider": provider, **(extra or {})}


def database_status():
    """Whether PostgreSQL answers."""
    try:
        return check_database_connection()
    except Exception as error:
        return {
            "available": False,
            "provider": "postgresql",
            "reason": "unavailable",
            "detail": type(error).__name__,
        }


def morphology_status():
    """Whether the local HebPipe model can be used."""
    try:
        return check_hebpipe_runtime()
    except ImportError:
        return {"available": False, "provider": "hebpipe", "reason": "dependency_missing"}
    except Exception as error:
        return {
            "available": False,
            "provider": "hebpipe",
            "reason": "runtime_error",
            "detail": type(error).__name__,
        }


# GET path -> function that returns the status payload.
STATUS_CHECKS = {
    "/api/database/status": database_status,
    "/api/tts/status": lambda: service_status(
        "google", get_google_tts_client, {"voices": sorted(GOOGLE_HEBREW_VOICES)}
    ),
    "/api/translate/status": lambda: service_status("google-nmt", get_google_translate_client),
    "/api/ocr/status": lambda: service_status("google-vision", get_google_vision_client),
    "/api/morphology/status": morphology_status,
}
