"""Input checks and status reporting of the cloud/model actions (no network, no credentials)."""

import unittest
from unittest import mock

from backend.integrations import (
    STATUS_CHECKS,
    analyze_word,
    recognize_image,
    service_status,
    synthesize_speech,
    translate_text,
)


class InputValidationTests(unittest.TestCase):
    def assertRejected(self, action, *args):
        with self.assertRaises(ValueError):
            action(*args)

    def test_translate_checks_text_and_language(self):
        self.assertRejected(translate_text, {"text": "  ", "target": "en"})
        self.assertRejected(translate_text, {"text": "x" * 5001, "target": "en"})
        self.assertRejected(translate_text, {"text": "שלום", "target": "fr"})

    def test_speech_checks_text_rate_and_voice(self):
        self.assertRejected(synthesize_speech, {"text": ""})
        self.assertRejected(synthesize_speech, {"text": "שלום", "rate": "fast"})
        self.assertRejected(synthesize_speech, {"text": "שלום", "rate": float("nan")})
        self.assertRejected(synthesize_speech, {"text": "x" * 4001})
        self.assertRejected(synthesize_speech, {"text": "שלום", "voice": "not-a-voice"})

    def test_successful_google_calls_record_the_characters_sent(self):
        client = mock.Mock()
        client.translate.return_value = {"translatedText": "hello"}
        with mock.patch("backend.integrations.get_google_translate_client", return_value=client), \
                mock.patch("backend.integrations.record_usage") as record:
            translate_text({"text": "שלום", "target": "en"})
        record.assert_called_once_with("translate", 4)

        tts_client, texttospeech = mock.Mock(), mock.Mock()
        tts_client.synthesize_speech.return_value.audio_content = b"mp3"
        with mock.patch("backend.integrations.get_google_tts_client", return_value=(tts_client, texttospeech)), \
                mock.patch("backend.integrations.record_usage") as record:
            synthesize_speech({"text": "שלום עולם"})
        record.assert_called_once_with("tts", 9)

    def test_word_analysis_checks_the_word(self):
        self.assertRejected(analyze_word, {"word": " "})
        self.assertRejected(analyze_word, {"word": "x" * 101})

    def test_an_upload_must_be_an_image_and_is_not_read_otherwise(self):
        def must_not_read():
            raise AssertionError("the body was read for a non-image upload")

        self.assertRejected(recognize_image, "text/plain", must_not_read)


class StatusTests(unittest.TestCase):
    def test_missing_dependency_and_credentials_are_reported_differently(self):
        def no_package():
            raise ImportError("google")

        def no_credentials():
            raise RuntimeError("no credentials")

        self.assertEqual(service_status("p", no_package)["reason"], "dependency_missing")
        broken = service_status("p", no_credentials)
        self.assertEqual((broken["available"], broken["reason"], broken["detail"]), (False, "credentials_missing", "RuntimeError"))

    def test_an_available_service_includes_extras(self):
        self.assertEqual(service_status("p", lambda: None, {"voices": ["a"]}), {"available": True, "provider": "p", "voices": ["a"]})

    def test_every_status_route_is_under_api(self):
        self.assertTrue(all(path.startswith("/api/") and path.endswith("/status") for path in STATUS_CHECKS))


if __name__ == "__main__":
    unittest.main()
