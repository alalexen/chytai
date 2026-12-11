#!/usr/bin/env python3
"""Create a reproducible local Python environment for Hebrew Reader."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import venv
from pathlib import Path

REQUIRED_PYTHON = (3, 12)
HEBPIPE_VERSION = "4.0.2.0"
FLAIR_VERSION = "0.13.0"

PROJECT_ROOT = Path(__file__).resolve().parents[1]
VENV_DIR = PROJECT_ROOT / ".venv"


def run(*args: str) -> None:
    """Run a setup command and surface nonzero exit status."""
    subprocess.run(args, cwd=PROJECT_ROOT, check=True)


def get_venv_python() -> Path:
    """Resolve the Python interpreter inside the project's virtual environment."""
    if os.name == "nt":
        return VENV_DIR / "Scripts" / "python.exe"
    return VENV_DIR / "bin" / "python"


def main() -> None:
    """Install required dependencies and prepare the local development environment."""
    if sys.version_info[:2] != REQUIRED_PYTHON:
        version = ".".join(map(str, sys.version_info[:3]))
        raise SystemExit(
            f"Python 3.12 is required. This interpreter is Python {version}."
        )

    if VENV_DIR.exists():
        shutil.rmtree(VENV_DIR)

    print("Creating .venv with Python 3.12...")
    venv.EnvBuilder(with_pip=True).create(VENV_DIR)

    python = str(get_venv_python())

    run(python, "-m", "pip", "install", "--upgrade", "pip", "setuptools", "wheel")
    # constraints.txt pins every package, including those pulled in indirectly.
    run(python, "-m", "pip", "install", "-r", "requirements.txt", "-c", "constraints.txt")

    # flair is installed without its declared dependencies (see requirements.txt): the
    # skipped ones only serve training and plotting.
    run(python, "-m", "pip", "install", f"flair=={FLAIR_VERSION}", "--no-deps", "-c", "constraints.txt")

    # Hebrew Reader uses HebPipe's tokenizer resources and pretrained Hebrew
    # segmentation model, not HebPipe's full NLP dependency stack.
    run(
        python,
        "-m",
        "pip",
        "install",
        f"hebpipe=={HEBPIPE_VERSION}",
        "--no-deps",
        "-c",
        "constraints.txt",
    )

    model_setup = r"""
import hashlib
import importlib.util
import os
import tempfile
from pathlib import Path
from urllib.request import urlopen

def package_dir(name):
    # Locate the installed package directory needed to download the model.
    spec = importlib.util.find_spec(name)
    if spec is None or not spec.submodule_search_locations:
        raise SystemExit(f"{name} package was not found after installation.")
    return Path(next(iter(spec.submodule_search_locations)))

def sha256_of(path):
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()

def download_verified(url, target, expected_sha256):
    # Download to a temp file, verify, then move into place: a partial or altered file never
    # becomes a model (these files are loaded as pickled ML models).
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(dir=target.parent, suffix=".part")
    temp = Path(temp_name)
    try:
        with os.fdopen(fd, "wb") as out, urlopen(url, timeout=60) as response:
            while chunk := response.read(1 << 20):
                out.write(chunk)
        if sha256_of(temp) != expected_sha256:
            raise SystemExit(f"Checksum mismatch for {url}; the file was not installed.")
        temp.replace(target)
    finally:
        temp.unlink(missing_ok=True)

hebpipe_dir = package_dir("hebpipe")
rftokenizer_dir = package_dir("rftokenizer")

downloads = [
    (
        hebpipe_dir / "models" / "heb.sm3",
        "https://gucorpling.org/amir/download/heb_models_v4/heb.sm3",
        "332c111f2df5dd3c98d5c166a8e4572e40daab4408dd636b57b280299df0d93c",
        "HebPipe segmentation model",
    ),
    (
        rftokenizer_dir / "models" / "heb.seg",
        "https://gucorpling.org/amir/download/heb_models_v4/heb.seg",
        "0da3dc98e1a5572160938969fa73fc4a645186f5a96330bee9f32e2c6bf1704a",
        "Hebrew Flair segmentation model",
    ),
]

for target, url, expected, label in downloads:
    if target.exists() and sha256_of(target) != expected:
        print(f"{label}: checksum differs, downloading again...")
        target.unlink()
    if not target.exists():
        print(f"Downloading {label}...")
        download_verified(url, target, expected)
    print(f"{label}: {target}")
"""
    run(python, "-c", model_setup)

    probe = r"""
import sklearn
import pandas
import flair
from backend.morphology import analyze_hebrew_word

if sklearn.__version__ != "1.4.1.post1":
    raise SystemExit(f"Unexpected scikit-learn version: {sklearn.__version__}")

if pandas.__version__ != "2.2.3":
    raise SystemExit(f"Unexpected Pandas version: {pandas.__version__}")

if flair.__version__ != "0.13.0":
    raise SystemExit(f"Unexpected Flair version: {flair.__version__}")

segments = analyze_hebrew_word("למקום")
if len(segments) < 2:
    raise SystemExit(f"Morphology probe failed: {segments}")

print("Morphology probe:", "|".join(segments))
"""
    run(python, "-c", probe)
    run(python, "-m", "unittest", "discover", "-s", "tests", "-p", "test_*.py")

    print()
    print("Setup complete.")
    print("Activate the environment:")
    if os.name == "nt":
        print(r"  .venv\Scripts\activate")
    else:
        print("  source .venv/bin/activate")
    print()
    print("Then start Hebrew Reader:")
    print("  python scripts/run_hebrew_reader.py")
    print()
    print("The launcher prepares the private PostgreSQL database,")
    print("applies migrations, and starts the web server.")


if __name__ == "__main__":
    main()
