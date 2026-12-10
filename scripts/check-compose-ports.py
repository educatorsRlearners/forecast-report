#!/usr/bin/env python3
"""Fail if a test compose override publishes a host port another stack uses.

Every override is checked against the dev stack's host ports. With the
default overrides, the e2e stack is also checked against the integration
stack's, so the two can run side by side. Ports are resolved as Compose
would resolve them: the e2e backend from E2E_PORT, else 18010; the
integration backend and db from IT_PORT and IT_DB_PORT, else 18000 and 15433.
Worktree-derived ports are checked by the unit tests of e2e/compose.js and
backend/tests/compose_names.py.

Uses only `docker compose config` output (no containers, no free host ports
needed). Usage: check-compose-ports.py [override.yml ...]
Defaults to the integration and e2e overrides.
"""

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE = ROOT / "docker-compose.yml"
DEFAULT_OVERRIDES = [
    ROOT / "docker-compose.integration.yml",
    ROOT / "docker-compose.e2e.yml",
]
INTEGRATION, E2E = DEFAULT_OVERRIDES


def published(*files: Path) -> set[str]:
    cmd = ["docker", "compose"]
    for f in files:
        cmd += ["-f", str(f)]
    cmd += ["config", "--format", "json"]
    out = subprocess.run(cmd, check=True, capture_output=True, text=True).stdout
    services = json.loads(out).get("services", {})
    return {
        str(p["published"])
        for svc in services.values()
        for p in svc.get("ports", [])
        if p.get("published")
    }


def main(argv: list[str]) -> int:
    overrides = [Path(a) for a in argv] or DEFAULT_OVERRIDES
    base_ports = published(BASE)
    failed = False
    for override in overrides:
        clash = sorted(published(BASE, override) & base_ports)
        if clash:
            failed = True
            print(
                f"FAIL {override.name} still publishes dev-stack host "
                f"port(s): {', '.join(clash)}",
                file=sys.stderr,
            )
        else:
            print(f"ok   {override.name}")
    if not argv:
        clash = sorted(published(BASE, E2E) & published(BASE, INTEGRATION))
        if clash:
            failed = True
            print(
                f"FAIL {E2E.name} publishes integration-stack host "
                f"port(s): {', '.join(clash)}",
                file=sys.stderr,
            )
        else:
            print(f"ok   {E2E.name} vs {INTEGRATION.name}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
