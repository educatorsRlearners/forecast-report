"""Choose the integration stack's compose project name and host ports.

The Python twin of e2e/compose.js (#217), for the integration suite
(test_integration_docker.py), which must not need Node:

- IT_PROJECT, IT_PORT and IT_DB_PORT, when set, win.
- The main checkout (where `.git` is a directory) and CI use
  `league_table_it`, backend port 18000 and db port 15433.
- A linked worktree (`git worktree add`, where `.git` is a file) derives all
  three from a hash of its checkout path: project `league_table_it_<dir>_<hash>`,
  backend port in 19000-19899 and db port in 16000-16899. The same path always
  gives the same values.

No port may be a dev-stack port (8000, 5433), the main e2e port (18010) or in
the e2e worktree range (18100-18999).

`python3 compose_names.py project|port|db-port` prints a value, so CI and
shell scripts read it from here instead of copying it. Stdlib only.
"""

from __future__ import annotations

import hashlib
import os
import re
import socket
import subprocess
import sys
from collections.abc import Mapping
from pathlib import Path
from typing import NamedTuple

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_PROJECT = "league_table_it"
DEFAULT_PORT = 18000
DEFAULT_DB_PORT = 15433
WORKTREE_PORT_BASE = 19000
WORKTREE_DB_PORT_BASE = 16000
WORKTREE_PORT_SPAN = 900
# Dev stack (8000, 5433) and the main e2e stack (18010).
RESERVED_PORTS = frozenset({8000, 5433, 18010})
# Ports e2e/compose.js derives for linked worktrees.
E2E_WORKTREE_PORTS = range(18100, 19000)
PROJECT_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9_-]*$")


class Settings(NamedTuple):
    project: str
    port: int
    db_port: int


def is_linked_worktree(repo_root: Path) -> bool:
    return (repo_root / ".git").is_file()


def _sanitize(text: str) -> str:
    return re.sub(r"[^a-z0-9_-]+", "_", text.lower()).strip("_-")[:30]


def _check_port(port: int, source: str) -> int:
    if not 1024 <= port <= 65535:
        raise ValueError(f"{source}={port} is not a port number between 1024 and 65535")
    if port in RESERVED_PORTS or port in E2E_WORKTREE_PORTS:
        raise ValueError(
            f"{source}={port} is reserved for the dev or e2e stack (8000, 5433, 18010, "
            "18100-18999); pick another port"
        )
    return port


def _parse_port(value: str, source: str) -> int:
    if not value.strip().isdigit():
        raise ValueError(f"{source}={value} is not a port number between 1024 and 65535")
    return _check_port(int(value), source)


def resolve_settings(repo_root: str | Path, linked_worktree: bool, env: Mapping[str, str] | None = None) -> Settings:
    """Pure, so the tests can drive it without touching the real checkout."""
    env = env or {}
    project, port, db_port = DEFAULT_PROJECT, DEFAULT_PORT, DEFAULT_DB_PORT
    if linked_worktree:
        root = str(repo_root)
        digest = hashlib.sha256(root.encode()).hexdigest()
        directory = _sanitize(os.path.basename(root)) or "worktree"
        project = f"{DEFAULT_PROJECT}_{directory}_{digest[:6]}"
        offset = int(digest[:8], 16) % WORKTREE_PORT_SPAN
        port, db_port = WORKTREE_PORT_BASE + offset, WORKTREE_DB_PORT_BASE + offset
    if env.get("IT_PROJECT"):
        if not PROJECT_NAME_RE.match(env["IT_PROJECT"]):
            raise ValueError(
                f"IT_PROJECT={env['IT_PROJECT']} is not a valid compose project name: use lowercase "
                "letters, digits, '-' and '_', starting with a letter or digit"
            )
        project = env["IT_PROJECT"]
    if env.get("IT_PORT"):
        port = _parse_port(env["IT_PORT"], "IT_PORT")
    if env.get("IT_DB_PORT"):
        db_port = _parse_port(env["IT_DB_PORT"], "IT_DB_PORT")
    if port == db_port:
        raise ValueError(f"IT_PORT and IT_DB_PORT are both {port}; they must differ")
    return Settings(project, port, db_port)


def current() -> Settings:
    return resolve_settings(REPO_ROOT, is_linked_worktree(REPO_ROOT), os.environ)


def compose_env(settings: Settings) -> dict[str, str]:
    """docker-compose.integration.yml reads the host ports from IT_PORT and IT_DB_PORT."""
    return {**os.environ, "IT_PORT": str(settings.port), "IT_DB_PORT": str(settings.db_port)}


def port_in_use(port: int) -> bool:
    with socket.socket() as probe:
        probe.settimeout(1)
        if probe.connect_ex(("127.0.0.1", port)) == 0:
            return True
    with socket.socket() as server:
        try:
            server.bind(("", port))
        except OSError:
            return True
    return False


def busy_port_message(settings: Settings, compose_args: list[str]) -> str | None:
    """Name a port something other than this project's own stack holds, or None.

    A stack left by an aborted run of this same project is fine: `compose up`
    reuses it.
    """
    for port, service, var in ((settings.port, "backend", "IT_PORT"), (settings.db_port, "db", "IT_DB_PORT")):
        if not port_in_use(port):
            continue
        own = subprocess.run(
            ["docker", "compose", *compose_args, "ps", "-q", "--status", "running", service],
            cwd=REPO_ROOT, env=compose_env(settings), capture_output=True, text=True, timeout=30,
        )
        if own.returncode == 0 and own.stdout.strip():
            continue
        return (
            f"integration {service} port {port} is already in use, so compose project "
            f"{settings.project} cannot publish it. Stop whatever is listening on {port}, or choose "
            f"another port, for example: {var}={19950 if var == 'IT_PORT' else 16950} make test-integration"
        )
    return None


if __name__ == "__main__":
    fields = {"project": "project", "port": "port", "db-port": "db_port"}
    if len(sys.argv) != 2 or sys.argv[1] not in fields:
        print("usage: compose_names.py project|port|db-port", file=sys.stderr)
        sys.exit(2)
    print(getattr(current(), fields[sys.argv[1]]))
