from app.db import resolve_database_url


def test_resolve_database_url_defaults_to_sqlite_memory(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    assert resolve_database_url(None) == "sqlite:///:memory:"


def test_resolve_database_url_passthrough_sqlite_file():
    assert resolve_database_url("sqlite:///./league_table.db") == "sqlite:///./league_table.db"


def test_resolve_database_url_normalizes_postgres_scheme():
    assert resolve_database_url("postgres://user:pw@host:5432/db") == (
        "postgresql+psycopg://user:pw@host:5432/db"
    )


def test_resolve_database_url_pins_psycopg_driver():
    assert resolve_database_url("postgresql://user:pw@host:5432/db") == (
        "postgresql+psycopg://user:pw@host:5432/db"
    )


def test_change_log_table_is_created_and_round_trips(tmp_path):
    from sqlalchemy import inspect

    from app.store import SqlAlchemyStore

    url = f"sqlite:///{tmp_path / 'log.db'}"
    store = SqlAlchemyStore(database_url=url, class_ids=["c1"])
    assert "change_log" in inspect(store._engine).get_table_names()
    assert store.list_change_log("c1") == []
    store.save_baseline(class_id="c1", student_id="s1", hours={"work": 4}, submitted_at="2026-01-01T00:00:00+00:00")
    store._engine.dispose()

    reopened = SqlAlchemyStore(database_url=url, class_ids=["c1"])
    [entry] = reopened.list_change_log("c1")
    assert entry["action"] == "baseline.submit" and entry["new_values"]["work_hours"] == 4


def test_old_weekly_updates_table_gains_superseded_by_column(tmp_path):
    from sqlalchemy import create_engine, inspect, text

    from app.store import SqlAlchemyStore

    url = f"sqlite:///{tmp_path / 'old.db'}"
    engine = create_engine(url)
    with engine.begin() as conn:
        conn.execute(text(
            "CREATE TABLE weekly_updates (pk INTEGER PRIMARY KEY AUTOINCREMENT, id VARCHAR, class_id VARCHAR, "
            "student_id VARCHAR, week_id VARCHAR, week_number INTEGER, work_hours FLOAT, childcare_hours FLOAT, "
            "eldercare_hours FLOAT, entered_at VARCHAR, reversed_by VARCHAR, reversed_at VARCHAR)"
        ))
    engine.dispose()
    store = SqlAlchemyStore(database_url=url, class_ids=["c1"])
    assert "superseded_by" in {c["name"] for c in inspect(store._engine).get_columns("weekly_updates")}


def test_old_notes_table_gains_goal_and_role_columns(tmp_path):
    from sqlalchemy import create_engine, inspect, text

    from app.store import SqlAlchemyStore

    url = f"sqlite:///{tmp_path / 'notes.db'}"
    engine = create_engine(url)
    with engine.begin() as conn:
        conn.execute(text(
            "CREATE TABLE notes (pk INTEGER PRIMARY KEY AUTOINCREMENT, id VARCHAR, instructor_id VARCHAR, "
            "class_id VARCHAR, student_id VARCHAR, body TEXT, created_at VARCHAR)"))
        conn.execute(text("INSERT INTO notes (id, instructor_id, class_id, student_id, body, created_at) "
                          "VALUES ('n1', 'i1', 'c1', 's13', 'old', '2025-11-03T11:20:00Z')"))
    engine.dispose()
    store = SqlAlchemyStore(database_url=url, class_ids=["c1"])
    assert {"author_role", "goal_agreed", "goal_met_at"} <= {c["name"] for c in inspect(store._engine).get_columns("notes")}
    [note] = store.list_notes("c1", "s13")
    assert (note["author_role"], note["goal_agreed"], note["goal_met_at"]) == ("instructor", None, None)
    store._engine.dispose()
    SqlAlchemyStore(database_url=url, class_ids=["c1"])._engine.dispose()  # a second start is a no-op


def test_resolve_database_url_leaves_explicit_driver_alone():
    assert resolve_database_url("postgresql+psycopg2://user:pw@host:5432/db") == (
        "postgresql+psycopg2://user:pw@host:5432/db"
    )


def test_make_engine_enables_pre_ping_for_postgres():
    from app.db import make_engine

    engine = make_engine("postgresql://user:pw@localhost:5432/db")  # lazy: no connection
    assert engine.pool._pre_ping is True


def test_make_engine_sqlite_does_not_pre_ping(tmp_path):
    from app.db import make_engine

    assert make_engine(f"sqlite:///{tmp_path / 'x.db'}").pool._pre_ping is False
    assert make_engine("sqlite:///:memory:").pool._pre_ping is False


def test_pre_ping_replaces_stale_pooled_connection():
    """A connection that fails its ping is discarded and a fresh one is used."""
    from sqlalchemy import create_engine, text

    # Same flag make_engine sets for Postgres, exercised on SQLite so no live DB is needed.
    engine = create_engine("sqlite://", pool_pre_ping=True)
    with engine.connect() as c:
        c.execute(text("select 1"))
    stale = engine.pool.connect()
    stale_dbapi = stale.dbapi_connection
    stale.close()  # back to the pool
    stale_dbapi.close()  # server drops it while idle

    with engine.connect() as c:
        assert c.execute(text("select 1")).scalar() == 1
        assert c.connection.dbapi_connection is not stale_dbapi


def test_v1_league_settings_columns_are_dropped_and_settings_still_save(tmp_path):
    """A database made by the v1 build has four extra NOT NULL columns; the new build drops them."""
    from sqlalchemy import create_engine, inspect, text

    from app.store import SqlAlchemyStore

    url = f"sqlite:///{tmp_path / 'v1.db'}"
    engine = create_engine(url)
    with engine.begin() as conn:
        conn.execute(text(
            "CREATE TABLE league_settings (class_id VARCHAR NOT NULL PRIMARY KEY, type_weights JSON NOT NULL, "
            "rate FLOAT NOT NULL, cap FLOAT NOT NULL, tie_breakers JSON NOT NULL, weights JSON)"
        ))
        conn.execute(text(
            "INSERT INTO league_settings VALUES ('c1', '{\"work\": 2}', 0.02, 1.5, '[\"homework\"]', '{\"homework\": 100}')"
        ))
    engine.dispose()

    store = SqlAlchemyStore(database_url=url, class_ids=["c1", "c9"])
    assert {c["name"] for c in inspect(store._engine).get_columns("league_settings")} == {"class_id", "weights", "score_ranges", "show_focus"}
    assert store.get_league_settings("c1") == {"weights": {"homework": 100}, "score_ranges": None}  # existing data kept
    assert store.save_league_settings("c9", {"weights": {"quizzes": 100}}) == {"weights": {"quizzes": 100}, "score_ranges": None}
    assert store.get_league_settings("c-new") == {"weights": None, "score_ranges": None}  # a new row inserts without the old columns
    store._engine.dispose()

    store = SqlAlchemyStore(database_url=url, class_ids=["c1"])  # a second start is a no-op
    assert store.get_league_settings("c9") == {"weights": {"quizzes": 100}, "score_ranges": None}


def test_fresh_database_has_no_retired_league_settings_columns():
    from sqlalchemy import inspect

    from app.store import SqlAlchemyStore

    store = SqlAlchemyStore(class_ids=["c1"])
    assert {c["name"] for c in inspect(store._engine).get_columns("league_settings")} == {"class_id", "weights", "score_ranges", "show_focus"}


def test_stored_risk_settings_are_ignored_on_open(tmp_path):
    """A database made before risk settings were removed still holds the table; the store leaves it alone."""
    from sqlalchemy import create_engine, text

    from app.store import SqlAlchemyStore

    url = f"sqlite:///{tmp_path / 'old.db'}"
    engine = create_engine(url)
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE risk_settings (class_id VARCHAR NOT NULL PRIMARY KEY, thresholds JSON, active JSON)"))
        conn.execute(text("INSERT INTO risk_settings VALUES ('c1', '{\"attendancePct\": 70}', '{}')"))
    engine.dispose()

    store = SqlAlchemyStore(database_url=url, class_ids=["c1"])
    assert store.get_league_settings("c1") == {"weights": None, "score_ranges": None}
    assert not hasattr(store, "get_risk_settings")
    with store._engine.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM risk_settings")).scalar() == 1
    store._engine.dispose()


def _old_league_settings(url: str, with_bands: bool, rows: list[str]) -> None:
    """A league_settings table as an older build made it: with a `bands` column, or with neither column."""
    from sqlalchemy import create_engine, text

    engine = create_engine(url)
    with engine.begin() as conn:
        bands = ", bands JSON" if with_bands else ""
        conn.execute(text(f"CREATE TABLE league_settings (class_id VARCHAR NOT NULL PRIMARY KEY, weights JSON{bands})"))
        for row in rows:
            conn.execute(text(f"INSERT INTO league_settings VALUES ({row})"))
    engine.dispose()


def test_old_bands_column_is_renamed_to_score_ranges_and_keeps_its_values(tmp_path):
    """#245: a database with the old `bands` column keeps each class's saved ranges, and NULL still
    means the defaults. Opening it a second time changes nothing and raises nothing."""
    from sqlalchemy import inspect

    from app.store import SqlAlchemyStore

    url = f"sqlite:///{tmp_path / 'bands.db'}"
    custom = [{"lower": 0, "upper": 59}, {"lower": 60, "upper": 96}, {"lower": 97, "upper": 100}]
    _old_league_settings(url, with_bands=True, rows=[
        "'c1', NULL, '[{\"lower\": 0, \"upper\": 59}, {\"lower\": 60, \"upper\": 96}, {\"lower\": 97, \"upper\": 100}]'",
        "'c2', NULL, NULL",
    ])
    for _ in range(2):
        store = SqlAlchemyStore(database_url=url, class_ids=["c1", "c2"])
        columns = {c["name"] for c in inspect(store._engine).get_columns("league_settings")}
        assert columns == {"class_id", "weights", "score_ranges", "show_focus"}
        assert store.get_league_settings("c1") == {"weights": None, "score_ranges": custom}
        assert store.get_league_settings("c2") == {"weights": None, "score_ranges": None}
        store._engine.dispose()


def test_database_with_neither_column_gains_score_ranges(tmp_path):
    from sqlalchemy import inspect

    from app.store import SqlAlchemyStore

    url = f"sqlite:///{tmp_path / 'older.db'}"
    _old_league_settings(url, with_bands=False, rows=["'c1', '{\"homework\": 100}'"])
    for _ in range(2):
        store = SqlAlchemyStore(database_url=url, class_ids=["c1"])
        columns = {c["name"] for c in inspect(store._engine).get_columns("league_settings")}
        assert columns == {"class_id", "weights", "score_ranges", "show_focus"}
        assert store.get_league_settings("c1") == {"weights": {"homework": 100}, "score_ranges": None}
        store._engine.dispose()
