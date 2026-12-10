"""How compose_names.py picks the integration project and host ports (#223). No Docker needed."""

import socket
import subprocess
import sys
from pathlib import Path

import pytest
from compose_names import (
    DEFAULT_DB_PORT,
    DEFAULT_PORT,
    DEFAULT_PROJECT,
    PROJECT_NAME_RE,
    Settings,
    port_in_use,
    resolve_settings,
)

HELPER = Path(__file__).with_name("compose_names.py")
FORBIDDEN = {8000, 5433, 18010, *range(18100, 19000)}


def test_main_checkout_keeps_the_fixed_names() -> None:
    assert resolve_settings("/src/league-table", linked_worktree=False) == Settings("league_table_it", 18000, 15433)
    assert (DEFAULT_PROJECT, DEFAULT_PORT, DEFAULT_DB_PORT) == ("league_table_it", 18000, 15433)


def test_linked_worktree_is_deterministic_and_in_range() -> None:
    root = "/src/league-table/.claude/worktrees/test-223"
    a = resolve_settings(root, linked_worktree=True)
    assert a == resolve_settings(root, linked_worktree=True)
    assert PROJECT_NAME_RE.match(a.project) and a.project.startswith("league_table_it_test-223_")
    assert 19000 <= a.port < 19900 and 16000 <= a.db_port < 16900


def test_two_worktrees_differ() -> None:
    a = resolve_settings("/src/lt/.claude/worktrees/feat-208", linked_worktree=True)
    b = resolve_settings("/src/lt/.claude/worktrees/feat-195", linked_worktree=True)
    assert a.project != b.project and a.port != b.port and a.db_port != b.db_port


def test_derived_values_avoid_every_other_stack_over_many_paths() -> None:
    for i in range(2000):
        s = resolve_settings(f"/tmp/wt-{i}", linked_worktree=True)
        assert s.port not in FORBIDDEN and s.db_port not in FORBIDDEN, s
        assert s.port not in (DEFAULT_PORT, DEFAULT_DB_PORT) and s.db_port not in (DEFAULT_PORT, DEFAULT_DB_PORT)
        assert s.port != s.db_port


@pytest.mark.parametrize("name", ["My Worktree!", "UPPER.case", "___", "ünïcödé", "a" * 80])
def test_derived_project_names_are_valid(name: str) -> None:
    assert PROJECT_NAME_RE.match(resolve_settings(f"/tmp/{name}", linked_worktree=True).project)


def test_overrides_win_when_all_three_are_set() -> None:
    env = {"IT_PROJECT": "my_it", "IT_PORT": "19950", "IT_DB_PORT": "16950"}
    for linked in (False, True):
        assert resolve_settings("/tmp/wt", linked_worktree=linked, env=env) == Settings("my_it", 19950, 16950)


@pytest.mark.parametrize(
    "env",
    [
        {"IT_PORT": "8000"},
        {"IT_DB_PORT": "5433"},
        {"IT_PORT": "18010"},
        {"IT_PORT": "18100"},
        {"IT_DB_PORT": "18999"},
        {"IT_PORT": "80"},
        {"IT_PORT": "abc"},
        {"IT_PORT": "15433"},  # equals the db port
        {"IT_PROJECT": "Bad Name"},
    ],
)
def test_bad_overrides_are_refused(env: dict[str, str]) -> None:
    with pytest.raises(ValueError):
        resolve_settings("/tmp/wt", linked_worktree=False, env=env)


def test_cli_prints_each_value() -> None:
    env = {"IT_PROJECT": "cli_it", "IT_PORT": "19951", "IT_DB_PORT": "16951", "PATH": ""}
    out = [
        subprocess.run([sys.executable, str(HELPER), what], env=env, capture_output=True, text=True, check=True).stdout
        for what in ("project", "port", "db-port")
    ]
    assert out == ["cli_it\n", "19951\n", "16951\n"]


def test_port_in_use_sees_a_listener() -> None:
    with socket.socket() as server:
        server.bind(("127.0.0.1", 0))
        server.listen()
        assert port_in_use(server.getsockname()[1])
