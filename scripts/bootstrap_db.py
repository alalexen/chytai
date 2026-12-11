#!/usr/bin/env python3
"""Bootstrap a private PostgreSQL instance for Hebrew Reader.

The managed database lives outside the repository under ~/.hebrew-reader and
binds only to 127.0.0.1. It requires a generated password for TCP connections
(stored only in the git-ignored .env) and allows the Unix socket only to the same
operating-system user. Existing DATABASE_URL configuration is respected, so the
script does not touch a user's work/system PostgreSQL installation.
"""

from __future__ import annotations

import argparse
import getpass
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
from pathlib import Path

from dotenv import dotenv_values
from sqlalchemy.engine import make_url

PROJECT_ROOT = Path(__file__).resolve().parents[1]
ENV_FILE = PROJECT_ROOT / ".env"
APP_HOME = Path.home() / ".hebrew-reader"
DATA_DIR = APP_HOME / "postgres"
LOG_FILE = APP_HOME / "postgres.log"
MANAGED_CONFIG = APP_HOME / "postgres.json"

DB_NAME = "hebrew_reader"
DB_HOST = "127.0.0.1"
DEFAULT_PORT = 55432
PORT_SCAN_LIMIT = 100


class BootstrapError(RuntimeError):
    """Raised when the managed PostgreSQL bootstrap cannot continue safely."""


def run(
    args: list[str],
    *,
    check: bool = True,
    capture_output: bool = False,
    env: dict[str, str] | None = None,
) -> subprocess.CompletedProcess[str]:
    """Run a subprocess inside the project and translate failures into actionable messages."""
    try:
        return subprocess.run(
            args,
            cwd=PROJECT_ROOT,
            check=check,
            text=True,
            capture_output=capture_output,
            env=env,
        )
    except subprocess.CalledProcessError as error:
        detail = (error.stderr or error.stdout or "").strip()
        command = " ".join(args)
        message = f"Command failed: {command}"
        if detail:
            message += f"\n{detail}"
        raise BootstrapError(message) from error


def postgres_major(binary: Path) -> str | None:
    """Read a PostgreSQL binary's major version."""
    result = run([str(binary), "--version"], check=False, capture_output=True)
    match = re.search(r"(\d+)(?:\.\d+)?", result.stdout or "")
    return match.group(1) if match else None


def find_postgres_bin_dir(expected_major: str | None = None) -> Path:
    """Find a PostgreSQL installation without changing system services."""
    path_pg_ctl = shutil.which("pg_ctl")
    if path_pg_ctl:
        candidate = Path(path_pg_ctl).resolve().parent
        postgres = candidate / "postgres"
        if postgres.exists():
            major = postgres_major(postgres)
            if expected_major is None or major == expected_major:
                return candidate

    brew = shutil.which("brew")
    if brew:
        formulas: list[str] = []
        if expected_major:
            formulas.append(f"postgresql@{expected_major}")
        formulas.extend(["postgresql@17", "postgresql@16", "postgresql@15", "postgresql"])

        seen: set[str] = set()
        for formula in formulas:
            if formula in seen:
                continue
            seen.add(formula)
            result = run(
                [brew, "--prefix", formula],
                check=False,
                capture_output=True,
            )
            if result.returncode != 0:
                continue

            candidate = Path(result.stdout.strip()) / "bin"
            postgres = candidate / "postgres"
            if not postgres.exists():
                continue

            major = postgres_major(postgres)
            if expected_major is None or major == expected_major:
                return candidate

    hint = (
        "PostgreSQL command-line tools were not found. "
        "On macOS install them with: brew install postgresql@15"
    )
    if expected_major:
        hint += f" (the existing Hebrew Reader cluster requires PostgreSQL {expected_major})"
    raise BootstrapError(hint)


def load_database_url() -> str | None:
    """Resolve an explicit database URL before considering a managed cluster."""
    value = os.environ.get("DATABASE_URL", "").strip()
    if value:
        return value

    if ENV_FILE.exists():
        value = str(dotenv_values(ENV_FILE).get("DATABASE_URL") or "").strip()
        if value:
            return value

    return None


def local_managed_port(database_url: str | None) -> int | None:
    """Infer the managed port only for our own local cluster."""
    if not database_url or not (DATA_DIR / "PG_VERSION").exists():
        return None

    try:
        url = make_url(database_url)
    except Exception:
        return None

    if url.get_backend_name() != "postgresql":
        return None
    if url.database != DB_NAME:
        return None
    if url.host not in {"localhost", "127.0.0.1"}:
        return None

    port = url.port or 5432
    if not (DEFAULT_PORT <= port < DEFAULT_PORT + PORT_SCAN_LIMIT):
        return None
    return port


def database_url_matches_managed(
    database_url: str | None,
    config: dict | None,
) -> bool:
    """Verify that the stored managed cluster matches the configured database."""
    port = local_managed_port(database_url)
    if port is None:
        return False
    if config is None:
        return True
    return port == int(config["port"])


def read_managed_config() -> dict | None:
    """Load the managed cluster connection metadata."""
    if not MANAGED_CONFIG.exists():
        return None
    try:
        payload = json.loads(MANAGED_CONFIG.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None

    if not isinstance(payload, dict):
        return None
    if not isinstance(payload.get("port"), int):
        return None
    return payload


def write_managed_config(port: int) -> None:
    """Persist connection details for the private database cluster."""
    APP_HOME.mkdir(parents=True, exist_ok=True)
    MANAGED_CONFIG.write_text(
        json.dumps(
            {
                "host": DB_HOST,
                "port": port,
                "database": DB_NAME,
                "data_dir": str(DATA_DIR),
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )


def connection_env(database_url: str) -> dict[str, str]:
    """Environment for psql/createdb so the password never appears in a command line."""
    env = os.environ.copy()
    url = make_url(database_url)
    if url.username:
        env["PGUSER"] = url.username
    if url.password:
        env["PGPASSWORD"] = url.password
    return env


def write_env(database_url: str, *, replace: bool = False) -> None:
    """Add DATABASE_URL without overwriting other local .env settings.

    With replace=True an existing DATABASE_URL line is replaced (a password-less URL for a
    brand-new, password-protected cluster would not work).
    """
    if ENV_FILE.exists():
        values = dotenv_values(ENV_FILE)
        if str(values.get("DATABASE_URL") or "").strip():
            if replace:
                lines = [
                    f"DATABASE_URL={database_url}" if line.startswith("DATABASE_URL=") else line
                    for line in ENV_FILE.read_text(encoding="utf-8").splitlines()
                ]
                ENV_FILE.write_text("\n".join(lines) + "\n", encoding="utf-8")
                ENV_FILE.chmod(0o600)
            return

        current = ENV_FILE.read_text(encoding="utf-8")
        separator = "" if not current or current.endswith("\n") else "\n"
        ENV_FILE.write_text(
            current
            + separator
            + "# Added by scripts/bootstrap_db.py\n"
            + f"DATABASE_URL={database_url}\n",
            encoding="utf-8",
        )
        return

    ENV_FILE.write_text(
        "# Created by scripts/bootstrap_db.py\n"
        "# This file is local and is ignored by Git.\n"
        f"DATABASE_URL={database_url}\n",
        encoding="utf-8",
    )
    ENV_FILE.chmod(0o600)


def port_is_free(port: int) -> bool:
    """Check whether a local TCP port can be used safely."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind((DB_HOST, port))
        except OSError:
            return False
    return True


def choose_free_port() -> int:
    """Find an available port reserved for the private PostgreSQL instance."""
    for port in range(DEFAULT_PORT, DEFAULT_PORT + PORT_SCAN_LIMIT):
        if port_is_free(port):
            return port
    raise BootstrapError(
        f"No free local port was found in {DEFAULT_PORT}-"
        f"{DEFAULT_PORT + PORT_SCAN_LIMIT - 1}."
    )


def cluster_is_running(pg_ctl: Path) -> bool:
    """Check whether the private PostgreSQL cluster is already running."""
    result = run(
        [str(pg_ctl), "status", "-D", str(DATA_DIR)],
        check=False,
        capture_output=True,
    )
    return result.returncode == 0


def initialize_cluster(bin_dir: Path, password: str) -> None:
    """Initialize only this application's isolated PostgreSQL data directory.

    Passwords are required for TCP; the Unix socket accepts only the same OS user.
    """
    if (DATA_DIR / "PG_VERSION").exists():
        return

    if DATA_DIR.exists() and any(DATA_DIR.iterdir()):
        raise BootstrapError(
            f"{DATA_DIR} exists but is not a PostgreSQL data directory. "
            "Move or remove that directory manually before retrying."
        )

    APP_HOME.mkdir(parents=True, exist_ok=True)
    initdb = bin_dir / "initdb"

    print(f"Initializing private PostgreSQL cluster in {DATA_DIR} ...")
    # The password goes through a private temporary file, not the command line.
    fd, password_file = tempfile.mkstemp(prefix="pgpass-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(password + "\n")
        run(
            [
                str(initdb),
                "-D",
                str(DATA_DIR),
                "--encoding=UTF8",
                "--auth-local=peer",
                "--auth-host=scram-sha-256",
                f"--pwfile={password_file}",
            ]
        )
    finally:
        Path(password_file).unlink(missing_ok=True)


def start_cluster(bin_dir: Path, port: int) -> None:
    """Launch the private database instance with its chosen port."""
    pg_ctl = bin_dir / "pg_ctl"

    if cluster_is_running(pg_ctl):
        print(f"Hebrew Reader PostgreSQL is already running on port {port}.")
        return

    if not port_is_free(port):
        raise BootstrapError(
            f"Port {port} is already in use by another process. "
            "Hebrew Reader will not stop or modify that process."
        )

    APP_HOME.mkdir(parents=True, exist_ok=True)

    print(f"Starting private PostgreSQL on {DB_HOST}:{port} ...")
    run(
        [
            str(pg_ctl),
            "start",
            "-D",
            str(DATA_DIR),
            "-l",
            str(LOG_FILE),
            "-o",
            f"-h {DB_HOST} -p {port}",
            "-w",
        ]
    )


def database_exists(bin_dir: Path, port: int, env: dict[str, str]) -> bool:
    """Check whether the Reader database has already been created."""
    psql = bin_dir / "psql"
    result = run(
        [
            str(psql),
            "-h",
            DB_HOST,
            "-p",
            str(port),
            "-d",
            "postgres",
            "-tAc",
            f"SELECT 1 FROM pg_database WHERE datname = '{DB_NAME}'",
        ],
        check=False,
        capture_output=True,
        env=env,
    )
    if result.returncode != 0:
        detail = (result.stderr or result.stdout or "").strip()
        raise BootstrapError(
            "Could not query the managed PostgreSQL server."
            + (f"\n{detail}" if detail else "")
        )
    return result.stdout.strip() == "1"


def ensure_database(bin_dir: Path, port: int, env: dict[str, str]) -> None:
    """Create the application's database only when it is missing."""
    if database_exists(bin_dir, port, env):
        return

    print(f"Creating database {DB_NAME} ...")
    run(
        [
            str(bin_dir / "createdb"),
            "-h",
            DB_HOST,
            "-p",
            str(port),
            DB_NAME,
        ],
        env=env,
    )


def apply_migrations(database_url: str) -> None:
    """Bring the managed database schema up to date."""
    print("Applying database migrations ...")
    env = os.environ.copy()
    env["DATABASE_URL"] = database_url
    run([sys.executable, "scripts/init_db.py"], env=env)


def seed_demo(database_url: str) -> None:
    """Populate demo records only when explicitly requested."""
    print("Adding optional demo data ...")
    env = os.environ.copy()
    env["DATABASE_URL"] = database_url
    run([sys.executable, "scripts/seed_demo.py"], env=env)


def bootstrap_managed_database(*, demo: bool = False) -> str:
    """Ensure the private Hebrew Reader PostgreSQL cluster is ready."""
    existing_url = load_database_url()
    config = read_managed_config()

    inferred_port = local_managed_port(existing_url)
    if config is None and inferred_port is not None:
        # This covers early installations created before postgres.json existed.
        write_managed_config(inferred_port)
        config = read_managed_config()

    if existing_url and not database_url_matches_managed(existing_url, config):
        print("Using existing DATABASE_URL configuration.")
        print("No PostgreSQL service or data directory will be modified.")
        apply_migrations(existing_url)
        if demo:
            seed_demo(existing_url)
        return existing_url

    expected_major = None
    pg_version_file = DATA_DIR / "PG_VERSION"
    if pg_version_file.exists():
        expected_major = pg_version_file.read_text(encoding="utf-8").strip()

    bin_dir = find_postgres_bin_dir(expected_major)
    new_cluster = not pg_version_file.exists()

    if config is not None:
        port = int(config["port"])
    elif inferred_port is not None:
        port = inferred_port
    else:
        port = choose_free_port()

    existing_password = make_url(existing_url).password if existing_url else None
    password = existing_password or (secrets.token_urlsafe(32) if new_cluster else None)

    if existing_url and (existing_password or not new_cluster):
        database_url = existing_url
    elif password:
        # A new cluster gets a generated password that lives only in the git-ignored .env.
        database_url = (
            make_url(f"postgresql+psycopg://{DB_HOST}:{port}/{DB_NAME}")
            .set(username=getpass.getuser(), password=password)
            .render_as_string(hide_password=False)
        )
    else:
        database_url = f"postgresql+psycopg://{DB_HOST}:{port}/{DB_NAME}"

    if new_cluster:
        initialize_cluster(bin_dir, password)

    write_managed_config(port)
    start_cluster(bin_dir, port)
    ensure_database(bin_dir, port, connection_env(database_url))
    write_env(database_url, replace=bool(password) and not existing_password)

    apply_migrations(database_url)
    if demo:
        seed_demo(database_url)

    print()
    print("Database ready.")
    print(f"Data directory: {DATA_DIR}")
    print(f"Connection: {DB_HOST}:{port}/{DB_NAME}")
    return database_url


def main() -> None:
    """Parse CLI options and perform safe bootstrap operations."""
    parser = argparse.ArgumentParser(
        description="Prepare Hebrew Reader's private PostgreSQL database."
    )
    parser.add_argument(
        "--demo",
        action="store_true",
        help="Seed the empty database with optional demo learning data.",
    )
    args = parser.parse_args()

    try:
        bootstrap_managed_database(demo=args.demo)
    except BootstrapError as error:
        raise SystemExit(f"Database setup failed: {error}") from error


if __name__ == "__main__":
    main()
