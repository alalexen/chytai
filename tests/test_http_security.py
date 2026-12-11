"""HTTP-layer security tests: static allowlist, local-only hosts and JSON-only writes."""

import http.client
import json
import threading
import unittest
from http.server import ThreadingHTTPServer

from backend.http_handler import HebrewReaderHandler, hostname_of, is_public_path, is_record_id


class PublicPathTests(unittest.TestCase):
    def test_web_app_files_are_public(self):
        for path in ["/", "/index.html", "/app.js", "/styles.css", "/ui/dom.js", "/styles/swiss.css"]:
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


if __name__ == "__main__":
    unittest.main()
