"""HTTP-layer security tests: static allowlist, local-only hosts and JSON-only writes."""

import http.client
import json
import threading
import unittest
from http.server import ThreadingHTTPServer

from backend.http_handler import HebrewReaderHandler, find_item_route
from backend.web_security import hostname_of, is_public_path, is_record_id


class PublicPathTests(unittest.TestCase):
    def test_web_app_files_are_public(self):
        for path in ["/", "/index.html", "/app.js", "/styles.css", "/theme-init.js", "/ui/dom.js", "/styles/swiss.css"]:
            self.assertTrue(is_public_path(path), path)

    def test_project_files_are_not_public(self):
        for path in [
            "/.env", "/.git/config", "/server.py", "/backend/http_handler.py", "/scripts/",
            "/requirements.txt", "/ui/../.env", "/%2e%2e/.env", "/ui/.hidden.js", "/README.md",
        ]:
            self.assertFalse(is_public_path(path), path)


    def test_nul_bytes_are_rejected(self):
        self.assertFalse(is_public_path("/ui/%00/x.js"))


class HostParsingTests(unittest.TestCase):
    def test_real_hosts_are_parsed(self):
        self.assertEqual(hostname_of("127.0.0.1:8000"), "127.0.0.1")
        self.assertEqual(hostname_of("localhost"), "localhost")
        self.assertEqual(hostname_of("[::1]:8000"), "::1")
        self.assertEqual(hostname_of("http://localhost:8000"), "localhost")

    def test_forged_values_do_not_resolve_to_localhost(self):
        self.assertEqual(hostname_of("evil.com\\@localhost"), "")
        self.assertEqual(hostname_of("localhost@evil.com"), "")
        self.assertEqual(hostname_of("localhost.evil.com"), "localhost.evil.com")


class RecordIdTests(unittest.TestCase):
    def test_accepts_plain_ids_only(self):
        self.assertTrue(is_record_id("42"))
        for value in ["", "-1", "4.2", "abc", "٤٢", "9" * 19]:
            self.assertFalse(is_record_id(value), value)


class ItemRouteTests(unittest.TestCase):
    def test_matches_records_by_prefix(self):
        label, identifier, delete, rename = find_item_route("/api/notes/7")
        self.assertEqual((label, identifier), ("Notes", "7"))
        self.assertTrue(callable(delete) and callable(rename))

    def test_flashcards_can_be_deleted_but_not_renamed(self):
        *_, rename = find_item_route("/api/flashcards/3")
        self.assertIsNone(rename)

    def test_other_paths_do_not_match(self):
        self.assertIsNone(find_item_route("/api/stats"))
        self.assertIsNone(find_item_route("/api/notes"))


class ServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), HebrewReaderHandler)
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def request(self, method, path, body=None, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        connection.request(method, path, body=body, headers=headers or {})
        response = connection.getresponse()
        data = response.read()
        connection.close()
        return response.status, data

    def test_serves_the_app(self):
        status, _ = self.request("GET", "/index.html")
        self.assertEqual(status, 200)

    def test_responses_carry_security_headers(self):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        connection.request("GET", "/index.html")
        response = connection.getresponse()
        response.read()
        connection.close()
        policy = response.getheader("Content-Security-Policy")
        self.assertIn("default-src 'self'", policy)
        self.assertIn("frame-ancestors 'none'", policy)
        self.assertNotIn("unsafe-inline", policy)
        self.assertEqual(response.getheader("X-Content-Type-Options"), "nosniff")
        self.assertEqual(response.getheader("Referrer-Policy"), "no-referrer")

    def test_index_has_no_inline_script_the_policy_would_block(self):
        _, body = self.request("GET", "/index.html")
        import re
        inline = re.findall(rb"<script(?![^>]*\bsrc=)[^>]*>", body)
        self.assertEqual(inline, [])

    def test_hides_environment_and_source_files(self):
        for path in ["/.env", "/.git/config", "/server.py", "/backend/texts.py", "/scripts/"]:
            status, _ = self.request("GET", path)
            self.assertEqual(status, 404, path)

    def test_rejects_foreign_host_header(self):
        status, _ = self.request("GET", "/index.html", headers={"Host": "evil.example"})
        self.assertEqual(status, 403)

    def test_rejects_foreign_origin(self):
        status, _ = self.request(
            "POST", "/api/texts", body="{}",
            headers={"Content-Type": "application/json", "Origin": "https://evil.example"},
        )
        self.assertEqual(status, 403)

    def test_writes_require_a_json_content_type(self):
        status, body = self.request(
            "POST", "/api/translate", body=json.dumps({"text": "x", "target": "en"}),
            headers={"Content-Type": "text/plain"},
        )
        self.assertEqual(status, 400)
        self.assertIn("application/json", json.loads(body)["error"])

    def test_a_bad_tts_rate_is_a_client_error(self):
        status, _ = self.request(
            "POST", "/api/tts", body=json.dumps({"text": "x", "rate": []}),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(status, 400)

    def test_json_body_must_be_an_object(self):
        status, _ = self.request(
            "POST", "/api/translate", body="[1, 2]",
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(status, 400)

    def post_json(self, path, payload, method="POST"):
        return self.request(
            method, path, body=json.dumps(payload), headers={"Content-Type": "application/json"}
        )

    def test_progress_endpoints_reject_bad_input_before_touching_the_database(self):
        self.assertEqual(self.post_json("/api/activity", {"mode": "nap", "seconds": 5})[0], 400)
        self.assertEqual(self.post_json("/api/activity", {"mode": "read"})[0], 400)
        self.assertEqual(self.post_json("/api/manual-pages", {"day": "2026-12-11", "pages": -3})[0], 400)
        self.assertEqual(self.post_json("/api/manual-pages", {"pages": 2})[0], 400)
        self.assertEqual(self.request("GET", "/api/stats?days=abc")[0], 400)
        self.assertEqual(self.request("GET", "/api/stats?days=-5")[0], 400)

    def test_note_requests_are_validated(self):
        self.assertEqual(self.post_json("/api/notes", {"text": "   "})[0], 400)
        self.assertEqual(self.post_json("/api/notes/abc", {"title": "x"}, method="PATCH")[0], 400)
        self.assertEqual(self.post_json("/api/notes/1", {"title": "  "}, method="PATCH")[0], 400)
        self.assertEqual(self.request("DELETE", "/api/notes/abc")[0], 400)

    def test_only_texts_and_notes_can_be_renamed(self):
        self.assertEqual(self.post_json("/api/flashcards/1", {"title": "x"}, method="PATCH")[0], 404)
        self.assertEqual(self.post_json("/api/stats", {"title": "x"}, method="PATCH")[0], 404)

    def test_patch_requires_a_json_content_type(self):
        status, _ = self.request("PATCH", "/api/notes/1", body='{"title": "x"}', headers={"Content-Type": "text/plain"})
        self.assertEqual(status, 400)


if __name__ == "__main__":
    unittest.main()
