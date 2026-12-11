"""Integration tests against the real docker-compose stack.

Unlike the rest of the suite (in-process FastAPI app + in-memory SQLite via
`TestClient`), these boot the actual Docker image and a real Postgres over
real HTTP, to catch the class of bug the fast suite can't see: bad
`DATABASE_URL` wiring, Postgres-specific SQL/JSON behaviour, and data that
doesn't actually survive a restart. Slow and requires Docker, so they're
excluded from the default `pytest` run (see `[tool.pytest.ini_options]`) and
opt-in via `make test-integration` / `pytest -m integration`.

The stack runs under its own compose project name and remapped ports
(docker-compose.integration.yml) so it never touches a stack you already
have running with plain `docker compose up`, or the integration stack of
another git worktree. compose_names.py chooses the project and ports.
"""

from __future__ import annotations

import json
import subprocess
import time
from typing import Any

import httpx2 as httpx
import psycopg
import pytest
from compose_names import REPO_ROOT, busy_port_message, compose_env, current

pytestmark = pytest.mark.integration

SETTINGS = current()
COMPOSE_ARGS = [
    "-p", SETTINGS.project,
    "-f", str(REPO_ROOT / "docker-compose.yml"),
    "-f", str(REPO_ROOT / "docker-compose.integration.yml"),
]
BASE_URL = f"http://localhost:{SETTINGS.port}"
DB_DSN = f"postgresql://league_table:league_table@localhost:{SETTINGS.db_port}/league_table"


def _compose(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["docker", "compose", *COMPOSE_ARGS, *args],
        cwd=REPO_ROOT, env=compose_env(SETTINGS), capture_output=True, text=True, timeout=180,
    )


def _wait_until_healthy(timeout: float = 90.0) -> None:
    deadline = time.time() + timeout
    last_error: Exception | str | None = None
    while time.time() < deadline:
        try:
            r = httpx.get(f"{BASE_URL}/login/options", timeout=2.0)
            if r.status_code == 200:
                return
            last_error = f"status {r.status_code}: {r.text}"
        except Exception as exc:  # just retrying until the port is up
            last_error = exc
        time.sleep(1)
    raise RuntimeError(f"backend never became healthy at {BASE_URL}: {last_error}")


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _row(table: str, **where: Any) -> dict | None:
    clause = " AND ".join(f"{k} = %s" for k in where)
    with psycopg.connect(DB_DSN) as conn, conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
        cur.execute(f"SELECT * FROM {table} WHERE {clause}", list(where.values()))
        return cur.fetchone()


@pytest.fixture(scope="module")
def stack():
    busy = busy_port_message(SETTINGS, COMPOSE_ARGS)
    if busy:
        pytest.exit(busy, returncode=1)
    up = _compose("up", "-d", "--build")
    assert up.returncode == 0, f"docker compose up failed:\n{up.stderr}"
    try:
        _wait_until_healthy()
        yield
    finally:
        down = _compose("down", "-v")
        assert down.returncode == 0, f"docker compose down failed:\n{down.stderr}"


def test_stack_serves_seeded_classes_over_http(stack):
    r = httpx.get(f"{BASE_URL}/login/options", timeout=5.0)
    assert r.status_code == 200
    classes = {c["id"] for c in r.json()["classes"]}
    assert classes == {"c1", "c2"}


def test_baseline_and_weekly_update_flow_persists_to_postgres(stack):
    with httpx.Client(base_url=BASE_URL, timeout=5.0) as client:
        # Student submits a baseline.
        r = client.put(
            "/me/commitments/baseline", params={"classId": "c1", "studentId": "s01"},
            json={"work": 10, "childcare": 2, "eldercare": 0, "study_this": 6, "study_other": 18,
                  "activities": [{"type": "club_sport", "hours": 4}]},  # s01's registrar schedule: 9 other credits
            headers=_auth("s01"),
        )
        assert r.status_code == 200, r.text
        baseline_id = r.json()["baseline"]["id"]

        # It landed in Postgres, not just the response body.
        row = _row("baselines", id=baseline_id)
        assert row is not None and row["status"] == "pending" and row["work_hours"] == 10
        assert row["activities"] == [{"type": "club_sport", "hours": 4}]
        assert [c["credits"] for c in row["other_classes"]] == [3, 3, 3]  # from the registrar, not the student
        assert row["study_this_hours"] == 6 and row["study_other_hours"] == 18

        # Instructor approves it.
        r = client.post(
            f"/classes/c1/commitments/baselines/{baseline_id}/decide",
            json={"decision": "approved", "effectiveFromWeek": 1, "message": "Looks right."}, headers=_auth("i1"),
        )
        assert r.status_code == 200, r.text
        assert _row("baselines", id=baseline_id)["status"] == "approved"
        assert _row("baselines", id=baseline_id)["message"] == "Looks right."

        # Student logs a weekly update for an editable week.
        editable = client.get(
            "/me/commitments", params={"classId": "c1", "studentId": "s01"}, headers=_auth("s01"),
        ).json()["editableWeeks"]
        week = editable[0]
        r = client.put(
            f"/me/commitments/weeks/{week}", params={"classId": "c1", "studentId": "s01"},
            json={"work": 12, "childcare": 3, "eldercare": 0}, headers=_auth("s01"),
        )
        assert r.status_code == 200, r.text
        update_id = next(u["id"] for u in r.json()["weeklyUpdates"] if u["week_number"] == week)

        assert _row("weekly_updates", id=update_id)["work_hours"] == 12

        # The distribution counts the student without naming them.
        r = client.get("/classes/c1/distribution/time", params={"week": week}, headers=_auth("s01"))
        assert r.status_code == 200, r.text
        assert r.json()["you_reported"] is True
        assert "s01" not in r.text


def test_league_settings_json_columns_round_trip(stack):
    with httpx.Client(base_url=BASE_URL, timeout=5.0) as client:
        patch = {"weights": {"homework": 50, "attendance": 10, "participation": 10, "project": 20, "quizzes": 10}}
        r = client.put("/classes/c2/settings", json=patch, headers=_auth("i1"))
        assert r.status_code == 200, r.text
        assert r.json()["weights"] == patch["weights"]

        # Read the JSON column back directly to make sure Postgres round-trips
        # the nested structure (not e.g. double-encoded as a JSON string).
        row = _row("league_settings", class_id="c2")
        assert row["weights"] == patch["weights"]
        assert not {"type_weights", "rate", "cap", "tie_breakers"} & set(row)


def test_v1_league_settings_columns_are_dropped_on_startup(stack):
    """A Postgres database made by the v1 build starts with this one and can still save settings."""
    with psycopg.connect(DB_DSN, autocommit=True) as conn:
        for ddl in (
            "ALTER TABLE league_settings ADD COLUMN IF NOT EXISTS type_weights JSON NOT NULL DEFAULT '{}'",
            "ALTER TABLE league_settings ADD COLUMN IF NOT EXISTS rate DOUBLE PRECISION NOT NULL DEFAULT 0.01",
            "ALTER TABLE league_settings ADD COLUMN IF NOT EXISTS cap DOUBLE PRECISION NOT NULL DEFAULT 1.25",
            "ALTER TABLE league_settings ADD COLUMN IF NOT EXISTS tie_breakers JSON NOT NULL DEFAULT '[]'",
            *(f"ALTER TABLE league_settings ALTER COLUMN {c} DROP DEFAULT"
              for c in ("type_weights", "rate", "cap", "tie_breakers")),
        ):
            conn.execute(ddl)
    assert "type_weights" in _row("league_settings", class_id="c2")

    restart = _compose("restart", "backend")
    assert restart.returncode == 0, restart.stderr
    _wait_until_healthy()

    row = _row("league_settings", class_id="c2")
    assert not {"type_weights", "rate", "cap", "tie_breakers"} & set(row)
    with httpx.Client(base_url=BASE_URL, timeout=5.0) as client:
        weights = {"homework": 40, "attendance": 15, "participation": 15, "project": 20, "quizzes": 10}
        r = client.put("/classes/c2/settings", json={"weights": weights}, headers=_auth("i1"))
        assert r.status_code == 200, r.text
    assert _row("league_settings", class_id="c2")["weights"] == weights


def test_old_bands_column_is_renamed_to_score_ranges_on_startup(stack):
    """#245: a Postgres database with the old `bands` column has it renamed to `score_ranges` on startup,
    keeping each class's saved ranges (NULL still means the defaults); a second restart changes nothing."""
    custom = [{"lower": 0, "upper": 59}, {"lower": 60, "upper": 96}, {"lower": 97, "upper": 100}]
    with psycopg.connect(DB_DSN, autocommit=True) as conn:
        conn.execute("ALTER TABLE league_settings RENAME COLUMN score_ranges TO bands")
        conn.execute("UPDATE league_settings SET bands = %s WHERE class_id = 'c1'", [json.dumps(custom)])
        conn.execute("UPDATE league_settings SET bands = NULL WHERE class_id = 'c2'")
    assert "bands" in _row("league_settings", class_id="c1")

    try:
        for _ in range(2):
            restart = _compose("restart", "backend")
            assert restart.returncode == 0, restart.stderr
            _wait_until_healthy()
            c1, c2 = _row("league_settings", class_id="c1"), _row("league_settings", class_id="c2")
            assert "score_ranges" in c1 and "bands" not in c1
            assert c1["score_ranges"] == custom and c2["score_ranges"] is None
            with httpx.Client(base_url=BASE_URL, timeout=10.0) as client:
                labels = {cid: [r["label"] for r in client.get(f"/classes/{cid}/distribution/score-ranges",
                                                               params={"week": 12}, headers=_auth("i1")).json()["scoreRanges"]]
                          for cid in ("c1", "c2")}
            assert labels == {"c1": ["97-100", "60-96", "0-59"], "c2": ["90-100", "80-89", "70-79", "60-69", "0-59"]}
    finally:
        with psycopg.connect(DB_DSN, autocommit=True) as conn:  # leave c1 on the defaults for the other tests
            conn.execute("UPDATE league_settings SET score_ranges = NULL WHERE class_id = 'c1'")
        restart = _compose("restart", "backend")
        assert restart.returncode == 0, restart.stderr
        _wait_until_healthy()


def test_stored_risk_settings_are_ignored_on_startup(stack):
    """A Postgres database made before risk settings were removed still holds the table and starts fine."""
    with psycopg.connect(DB_DSN, autocommit=True) as conn:
        conn.execute("CREATE TABLE IF NOT EXISTS risk_settings "
                     "(class_id VARCHAR NOT NULL PRIMARY KEY, thresholds JSON, active JSON)")
        conn.execute("INSERT INTO risk_settings VALUES ('c1', '{}', '{}') ON CONFLICT DO NOTHING")
    restart = _compose("restart", "backend")
    assert restart.returncode == 0, restart.stderr
    _wait_until_healthy()
    with httpx.Client(base_url=BASE_URL, timeout=5.0) as client:
        r = client.get("/classes/c1/students", params={"week": 11}, headers=_auth("i1"))
        assert r.status_code == 200 and len(r.json()["students"]) == 24


def test_support_reports_hand_calculated_on_postgres(stack):
    expected = {"s04": ("Support recommended", "Work handed in"), "s10": ("Priority support", "Steady progress"),
                "s02": ("Support recommended", "Manageable workload"), "s11": ("On track", None)}
    with httpx.Client(base_url=BASE_URL, timeout=10.0) as client:
        for sid, (level, focus) in expected.items():
            r = client.get(f"/classes/c1/students/{sid}/support", params={"week": 11}, headers=_auth("i1"))
            assert r.status_code == 200, r.text
            body = r.json()
            assert body["level"]["label"] == level and (body["focusArea"] or {}).get("label") == focus
            assert body["referrals"] == []
        assert client.get("/classes/c1/students/s04/support", headers=_auth("s01")).status_code == 403


def test_notes_with_goal_persist_and_old_notes_table_is_upgraded(stack):
    with httpx.Client(base_url=BASE_URL, timeout=10.0) as client:
        r = client.post("/classes/c1/students/s04/notes", json={"body": "Talked", "goalAgreed": "Hand in 2 tasks"},
                        headers=_auth("i1"))
        assert r.status_code == 201, r.text
        note_id = r.json()["id"]
        assert client.patch(f"/classes/c1/students/s04/notes/{note_id}", json={"goalMet": True},
                            headers=_auth("i1")).status_code == 200
    row = _row("notes", id=note_id)
    assert row["author_role"] == "instructor" and row["goal_agreed"] == "Hand in 2 tasks" and row["goal_met_at"]
    assert _row("change_log", action="note.goal_met", student_id="s04") is not None

    # A database made before this slice has no goal or role columns; the next start adds them, keeping rows.
    with psycopg.connect(DB_DSN, autocommit=True) as conn:
        for column in ("author_role", "goal_agreed", "goal_met_at"):
            conn.execute(f"ALTER TABLE notes DROP COLUMN {column}")
    restart = _compose("restart", "backend")
    assert restart.returncode == 0, restart.stderr
    _wait_until_healthy()
    old = _row("notes", id="n1")
    assert old["author_role"] == "instructor" and old["goal_agreed"] is None and old["goal_met_at"] is None


def _active_baseline_id(client: httpx.Client) -> str:
    r = client.get("/me/commitments", params={"classId": "c1", "studentId": "s01"}, headers=_auth("s01"))
    assert r.status_code == 200
    return r.json()["activeBaseline"]["id"]


def test_data_survives_backend_container_restart(stack):
    # Proves persistence lives in Postgres, not backend process memory -
    # the whole point of this feature (the default DATABASE_URL is an
    # in-memory SQLite DB that would lose everything here).
    with httpx.Client(base_url=BASE_URL, timeout=5.0) as client:
        before_id = _active_baseline_id(client)

    restart = _compose("restart", "backend")
    assert restart.returncode == 0, restart.stderr
    _wait_until_healthy()

    with httpx.Client(base_url=BASE_URL, timeout=5.0) as client:
        assert _active_baseline_id(client) == before_id


def test_data_survives_full_stack_recreation(stack):
    # `stop`/`up` (not `down -v`) recreates both containers against the same
    # named volume, exercising that the Postgres data directory - not just
    # the running process - is what's durable.
    before = _row("league_settings", class_id="c2")
    assert before is not None

    stop = _compose("stop")
    assert stop.returncode == 0, stop.stderr
    up = _compose("up", "-d")
    assert up.returncode == 0, up.stderr
    _wait_until_healthy()

    after = _row("league_settings", class_id="c2")
    assert after == before
