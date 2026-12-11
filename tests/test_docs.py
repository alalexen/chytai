"""The README must not point at missing files."""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class ReadmeTests(unittest.TestCase):
    def test_linked_images_and_documents_exist(self):
        readme = (ROOT / "README.md").read_text()
        targets = re.findall(r"!?\[[^\]]*\]\((?!https?://)([^)#]+)\)", readme)
        self.assertTrue(targets)
        for target in targets:
            self.assertTrue((ROOT / target).exists(), f"README links to a missing file: {target}")


if __name__ == "__main__":
    unittest.main()
