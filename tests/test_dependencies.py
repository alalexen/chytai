"""Dependency versions are pinned and agree with the full constraints file."""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def read_pins(path):
    """name (normalized) -> version for every `name==version` line."""
    pins = {}
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        match = re.fullmatch(r"([A-Za-z0-9_.\-]+)(?:\[[^\]]+\])?==([^\s;]+)", line)
        if not match:
            raise AssertionError(f"{path.name}: not an exact pin: {line!r}")
        pins[re.sub(r"[-_.]+", "-", match.group(1)).lower()] = match.group(2)
    return pins


class DependencyPinTests(unittest.TestCase):
    def test_every_requirement_is_an_exact_pin(self):
        self.assertTrue(read_pins(ROOT / "requirements.txt"))

    def test_requirements_match_the_constraints(self):
        constraints = read_pins(ROOT / "constraints.txt")
        for file in ("requirements.txt", "requirements-dev.txt"):
            for name, version in read_pins(ROOT / file).items():
                self.assertEqual(constraints.get(name), version, f"{name} in {file} differs from constraints.txt")


if __name__ == "__main__":
    unittest.main()
