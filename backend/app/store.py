"""Read-write AppStore matching frontend createToyAppStore contract.

League settings: {weights|None, score_ranges|None}
Baselines: {id, student_id, work_hours, childcare_hours, eldercare_hours,
  status, effective_from_week, submitted_at, decided_by, decided_at}
Weekly updates: {id, student_id, week_id, week_number, work_hours,
  childcare_hours, eldercare_hours, entered_at, reversed_by, reversed_at}
Notes: {id, instructor_id, class_id, student_id, body, created_at}.

SqlAlchemyStore is the only implementation: it talks to whatever database
`DATABASE_URL` points at (see app/db.py), SQLite by default. It is written
against SQLAlchemy Core/ORM only, so a Postgres (or any other) URL works
without code changes here.
"""

from __future__ import annotations

import threading
from typing import Protocol

from sqlalchemy import inspect, select, text
from sqlalchemy.engine import Engine

from app.commitments import DEFAULT_ACTIVITY_TYPES, DEFAULT_STUDY_RATIO, resolve_week
from app.db import Base, make_engine, make_session_factory
from app.db_models import (
    BaselineRow,
    ChangeLogRow,
    CommitmentSettingsRow,
    FocusAckRow,
    LeagueSettingsRow,
    NoteRow,
    ReferralRow,
    ResourceRow,
    WeeklyUpdateRow,
)

RETIRED_LEAGUE_SETTINGS_COLUMNS = ("type_weights", "rate", "cap", "tie_breakers")


class AppStore(Protocol):
    kind: str
    label: str

    def get_league_settings(self, class_id: str) -> dict: ...
    def save_league_settings(self, class_id: str, patch: dict) -> dict: ...
    def list_baselines(self, class_id: str) -> list[dict]: ...
    def list_weekly_updates(self, class_id: str) -> list[dict]: ...
    def get_commitments(self, class_id: str, student_id: str) -> dict: ...
    def get_commitment_settings(self, class_id: str) -> dict: ...
    def save_commitment_settings(self, class_id: str, patch: dict) -> dict: ...
    def save_baseline(self, *, class_id: str, student_id: str, hours: dict, submitted_at: str,
                      actor_id: str | None = None) -> dict: ...
    def save_weekly_update(self, *, class_id: str, student_id: str, week_id: str, week_number: int,
                           hours: dict, entered_at: str, actor_id: str | None = None) -> dict: ...
    def list_pending_baselines(self, class_id: str) -> list[dict]: ...
    def decide_baseline(self, *, class_id: str, baseline_id: str, status: str, effective_from_week: int | None,
                        decided_by: str, decided_at: str, message: str | None = None) -> dict: ...
    def reverse_weekly_update(self, *, class_id: str, update_id: str, reversed_by: str, reversed_at: str) -> dict: ...
    def add_note(self, *, class_id: str, student_id: str, author_id: str, author_role: str, body: str,
                 goal_agreed: str | None, week_id: str | None, at: str) -> dict: ...
    def get_note(self, class_id: str, student_id: str, note_id: str) -> dict | None: ...
    def mark_goal_met(self, *, class_id: str, student_id: str, note_id: str, actor_id: str, actor_role: str,
                      week_id: str | None, at: str) -> dict: ...
    def list_notes(self, class_id: str, student_id: str | None = None) -> list[dict]: ...
    def list_change_log(self, class_id: str, student_id: str | None = None) -> list[dict]: ...
    def list_resources(self, class_id: str) -> list[dict]: ...
    def add_referrals(self, *, class_id: str, student_id: str, instructor_id: str, resource_ids: list[str],
                      message: str | None, at: str) -> list[dict]: ...
    def list_referrals(self, class_id: str, student_id: str | None = None) -> list[dict]: ...
    def get_show_focus(self, class_id: str) -> bool: ...
    def set_show_focus(self, class_id: str, value: bool, *, actor_id: str, at: str) -> bool: ...
    def has_focus_ack(self, class_id: str, student_id: str, factor_key: str, week: int) -> bool: ...
    def add_focus_ack(self, class_id: str, student_id: str, factor_key: str, week: int) -> None: ...


_BASELINE_FIELDS = (
    "id", "student_id", "work_hours", "childcare_hours", "eldercare_hours",
    "status", "effective_from_week", "submitted_at", "decided_by", "decided_at",
    "activities", "other_classes", "study_this_hours", "study_other_hours", "message",
)
_UPDATE_FIELDS = (
    "id", "student_id", "week_id", "week_number", "work_hours",
    "childcare_hours", "eldercare_hours", "entered_at", "reversed_by", "reversed_at",
    "activities", "other_classes",
)
# Seed rows made before the baseline grew activities, other classes and a study plan omit these.
_SEED_DEFAULTS = {"activities": [], "other_classes": [], "study_this_hours": 0, "study_other_hours": 0,
                  "message": None}
_LOG_FIELDS = ("id", "actor_id", "actor_role", "action", "student_id", "week_id", "old_values", "new_values", "at")
_RESOURCE_FIELDS = ("id", "class_id", "key", "category", "name", "description", "location", "link", "hours",
                    "contact", "cost", "audience", "enabled", "is_placeholder")
_REFERRAL_FIELDS = ("id", "class_id", "student_id", "instructor_id", "resource_id", "message", "created_at")
_NOTE_FIELDS = ("id", "instructor_id", "author_role", "class_id", "student_id", "body", "goal_agreed", "goal_met_at",
                "created_at")
_NOTE_DEFAULTS = {"author_role": "instructor", "goal_agreed": None, "goal_met_at": None}


_LOG_HOURS_KEYS = {"work": "work_hours", "childcare": "childcare_hours", "eldercare": "eldercare_hours",
                   "study_this": "study_this_hours", "study_other": "study_other_hours"}


def _log_hours_keys(values: dict | None) -> dict | None:
    """Present stored log hours under the API's `*_hours` keys (rows keep the short keys)."""
    if values is None:
        return None
    return {_LOG_HOURS_KEYS.get(k, k): v for k, v in values.items()}


def _row_to_dict(row, fields: tuple[str, ...]) -> dict:
    out = {f: getattr(row, f) for f in fields}
    for key in ("activities", "other_classes"):
        if key in out:
            out[key] = [dict(item) for item in out[key] or []]
    for key in ("study_this_hours", "study_other_hours"):
        if key in out:
            out[key] = out[key] or 0
    return out


def _hours_columns(hours: dict, *, study: bool = False) -> dict:
    """Map an hours dict to row columns, treating missing or None as 0 or empty."""
    cols = {
        "work_hours": hours.get("work", 0) or 0,
        "childcare_hours": hours.get("childcare", 0) or 0,
        "eldercare_hours": hours.get("eldercare", 0) or 0,
        "activities": [dict(a) for a in hours.get("activities") or []],
        "other_classes": [dict(c) for c in hours.get("other_classes") or []],
    }
    if study:
        cols["study_this_hours"] = hours.get("study_this", 0) or 0
        cols["study_other_hours"] = hours.get("study_other", 0) or 0
    return cols


def _new_league_row(class_id: str) -> LeagueSettingsRow:
    return LeagueSettingsRow(class_id=class_id, weights=None)


def _new_settings_row(class_id: str, settings: dict | None = None) -> CommitmentSettingsRow:
    settings = settings or {}
    return CommitmentSettingsRow(
        class_id=class_id, credits=settings.get("credits"), class_time=settings.get("class_time"),
        study_ratio=settings.get("study_ratio", DEFAULT_STUDY_RATIO),
        activity_types=settings.get("activity_types") or [dict(t) for t in DEFAULT_ACTIVITY_TYPES],
    )


def _settings_dict(row: CommitmentSettingsRow) -> dict:
    return {"credits": row.credits, "class_time": row.class_time, "study_ratio": row.study_ratio,
            "activity_types": [dict(t) for t in row.activity_types or DEFAULT_ACTIVITY_TYPES]}


def _next_id(existing_ids: list[str], prefix: str) -> str:
    seq = 0
    for existing in existing_ids:
        if existing.startswith(prefix):
            try:
                seq = max(seq, int(existing[len(prefix):]))
            except ValueError:
                pass
    return f"{prefix}{seq + 1}"


class SqlAlchemyStore:
    kind = "sql"
    label = "SQL database"

    def __init__(self, engine: Engine | None = None, database_url: str | None = None,
                class_ids: list[str] | None = None, seed: dict | None = None) -> None:
        self._lock = threading.RLock()
        self._engine = engine or make_engine(database_url)
        Base.metadata.create_all(self._engine)
        self._add_missing_columns()
        self._drop_retired_columns()
        self._Session = make_session_factory(self._engine)
        self._seed(class_ids or [], seed or {})

    def _add_missing_columns(self) -> None:
        """create_all adds tables but not columns; upgrade databases made before these columns."""
        added = {
            "weekly_updates": [("superseded_by", "VARCHAR"), ("activities", "JSON"), ("other_classes", "JSON")],
            "baselines": [("activities", "JSON"), ("other_classes", "JSON"),
                          ("study_this_hours", "FLOAT NOT NULL DEFAULT 0"),
                          ("study_other_hours", "FLOAT NOT NULL DEFAULT 0"), ("message", "TEXT")],
            "change_log": [("actor_role", "VARCHAR")],
            "league_settings": [("show_focus", "BOOLEAN NOT NULL DEFAULT FALSE")],
            "notes": [("author_role", "VARCHAR NOT NULL DEFAULT 'instructor'"), ("goal_agreed", "VARCHAR"),
                      ("goal_met_at", "VARCHAR")],
        }
        for table, columns in added.items():
            present = {c["name"] for c in inspect(self._engine).get_columns(table)}
            for name, sql_type in columns:
                if name not in present:
                    with self._engine.begin() as conn:
                        conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {sql_type}"))
        # Score range boundaries arrived in phase 2 as a column named `bands` (issue #245 renamed it).
        # Rename an old `bands` column, keeping its values; a database older still gains the column.
        # NULL means the defaults. Each step checks first, so running it twice changes nothing.
        league = {c["name"] for c in inspect(self._engine).get_columns("league_settings")}
        if "score_ranges" not in league:
            with self._engine.begin() as conn:
                if "bands" in league:
                    conn.execute(text("ALTER TABLE league_settings RENAME COLUMN bands TO score_ranges"))
                else:
                    json_type = "JSONB" if self._engine.dialect.name == "postgresql" else "JSON"
                    conn.execute(text(f"ALTER TABLE league_settings ADD COLUMN score_ranges {json_type}"))

    def _drop_retired_columns(self) -> None:
        """Databases made by v1 still hold the retired league_settings columns (type weights,
        commitment rate and cap, tie-breakers). Their NOT NULL constraints would reject new
        rows, so drop them. Idempotent: a fresh or already-upgraded table is left alone."""
        present = {c["name"] for c in inspect(self._engine).get_columns("league_settings")}
        # SQLite has no DROP COLUMN IF EXISTS, so it is only issued after checking the column exists.
        if_exists = "IF EXISTS " if self._engine.dialect.name == "postgresql" else ""
        with self._engine.begin() as conn:
            for column in RETIRED_LEAGUE_SETTINGS_COLUMNS:
                if column in present:
                    conn.execute(text(f"ALTER TABLE league_settings DROP COLUMN {if_exists}{column}"))

    # session helper

    def _session(self):
        return self._Session()

    # seeding (mirrors the old MemoryStore's constructor)

    def _seed(self, class_ids: list[str], seed: dict) -> None:
        with self._lock, self._session() as session:
            for cid in class_ids:
                if session.get(LeagueSettingsRow, cid) is None:
                    session.add(LeagueSettingsRow(class_id=cid, weights=seed.get("weights", {}).get(cid)))
                if session.get(CommitmentSettingsRow, cid) is None:
                    session.add(_new_settings_row(cid, seed.get("commitment_settings", {}).get(cid)))
                for b in seed.get("baselines", {}).get(cid, []):
                    if session.scalar(select(BaselineRow).where(BaselineRow.id == b["id"])) is None:
                        session.add(BaselineRow(class_id=cid, **{k: b.get(k, _SEED_DEFAULTS.get(k))
                                                                 for k in _BASELINE_FIELDS}))
                for u in seed.get("weekly_updates", {}).get(cid, []):
                    if session.scalar(select(WeeklyUpdateRow).where(WeeklyUpdateRow.id == u["id"])) is None:
                        session.add(WeeklyUpdateRow(class_id=cid, **{k: u.get(k, _SEED_DEFAULTS.get(k))
                                                                     for k in _UPDATE_FIELDS}))
            for cid in class_ids:
                if session.scalar(select(ResourceRow.pk).where(ResourceRow.class_id == cid).limit(1)) is None:
                    for r in seed.get("resources", {}).get(cid, []):
                        session.add(ResourceRow(**{k: r[k] for k in _RESOURCE_FIELDS}))
            for n in seed.get("notes", []):
                if session.scalar(select(NoteRow).where(NoteRow.id == n["id"])) is None:
                    session.add(NoteRow(**{k: n.get(k, _NOTE_DEFAULTS.get(k)) for k in _NOTE_FIELDS}))
            session.commit()

    def _get_or_create_league_row(self, session, class_id: str) -> LeagueSettingsRow:
        row = session.get(LeagueSettingsRow, class_id)
        if row is None:
            row = _new_league_row(class_id)
            session.add(row)
            session.commit()
        return row

    @staticmethod
    def _league_dict(row: LeagueSettingsRow) -> dict:
        return {
            "weights": dict(row.weights) if row.weights is not None else None,
            "score_ranges": [dict(b) for b in row.score_ranges] if row.score_ranges is not None else None,
        }

    # league settings

    def get_league_settings(self, class_id: str) -> dict:
        with self._lock, self._session() as session:
            row = self._get_or_create_league_row(session, class_id)
            return self._league_dict(row)

    def save_league_settings(self, class_id: str, patch: dict) -> dict:
        with self._lock, self._session() as session:
            row = self._get_or_create_league_row(session, class_id)
            if "weights" in patch and patch["weights"] is not None:
                row.weights = dict(patch["weights"])
            if patch.get("score_ranges") is not None:
                row.score_ranges = [{"lower": b["lower"], "upper": b["upper"]} for b in patch["score_ranges"]]
            session.commit()
            session.refresh(row)
            return self._league_dict(row)

    # change log

    @staticmethod
    def _hours_dict(row) -> dict:
        """What a change-log row records for a baseline or weekly update (study only for a baseline)."""
        values = {"work": row.work_hours, "childcare": row.childcare_hours, "eldercare": row.eldercare_hours,
                  "activities": [dict(a) for a in row.activities or []],
                  "other_classes": [dict(c) for c in row.other_classes or []]}
        if isinstance(row, BaselineRow):
            values["study_this"] = row.study_this_hours or 0
            values["study_other"] = row.study_other_hours or 0
        return values

    @staticmethod
    def _weekly_values(hours: dict) -> dict:
        """The part of resolved hours a weekly update can change (the study plan is baseline-only)."""
        return {k: hours[k] for k in ("work", "childcare", "eldercare", "activities", "other_classes")}

    def _add_log(self, session, *, class_id: str, actor_id: str, actor_role: str, action: str, student_id: str,
                 week_id: str | None, old_values: dict | None, new_values: dict | None, at: str) -> None:
        """Stage a log entry in the caller's session so it commits with the change."""
        existing_ids = session.scalars(select(ChangeLogRow.id).where(ChangeLogRow.class_id == class_id)).all()
        session.add(ChangeLogRow(
            id=_next_id(list(existing_ids), f"{class_id}-log"), class_id=class_id, actor_id=actor_id,
            actor_role=actor_role, action=action, student_id=student_id, week_id=week_id, old_values=old_values,
            new_values=new_values, at=at,
        ))

    @staticmethod
    def _student_live_updates(class_id: str, student_id: str):
        """Query for a student's weekly updates that have not been replaced by a later edit, oldest first."""
        return (select(WeeklyUpdateRow)
                .where(WeeklyUpdateRow.class_id == class_id, WeeklyUpdateRow.student_id == student_id,
                       WeeklyUpdateRow.superseded_by.is_(None))
                .order_by(WeeklyUpdateRow.pk))

    def _hours_in_effect(self, session, class_id: str, student_id: str, week_number: int) -> dict:
        """resolve_week over the student's live rows (autoflush makes pending changes visible)."""
        baselines = session.scalars(
            select(BaselineRow).where(BaselineRow.class_id == class_id, BaselineRow.student_id == student_id)
            .order_by(BaselineRow.pk)
        ).all()
        updates = session.scalars(self._student_live_updates(class_id, student_id)).all()
        return resolve_week([_row_to_dict(b, _BASELINE_FIELDS) for b in baselines],
                            [_row_to_dict(u, _UPDATE_FIELDS) for u in updates], week_number)

    def list_change_log(self, class_id: str, student_id: str | None = None) -> list[dict]:
        with self._lock, self._session() as session:
            query = select(ChangeLogRow).where(ChangeLogRow.class_id == class_id)
            if student_id:
                query = query.where(ChangeLogRow.student_id == student_id)
            rows = session.scalars(query.order_by(ChangeLogRow.pk.desc())).all()
            entries = [_row_to_dict(r, _LOG_FIELDS) for r in rows]
        for entry in entries:
            for key in ("old_values", "new_values"):
                entry[key] = _log_hours_keys(entry[key])
        return entries

    # resources, referrals, My focus

    def list_resources(self, class_id: str) -> list[dict]:
        with self._lock, self._session() as session:
            rows = session.scalars(select(ResourceRow).where(ResourceRow.class_id == class_id)
                                   .order_by(ResourceRow.pk)).all()
            return [_row_to_dict(r, _RESOURCE_FIELDS) for r in rows]

    def add_referrals(self, *, class_id: str, student_id: str, instructor_id: str, resource_ids: list[str],
                      message: str | None, at: str) -> list[dict]:
        """One referral per resource, each with its change-log entry, in one transaction."""
        with self._lock, self._session() as session:
            existing = list(session.scalars(select(ReferralRow.id).where(ReferralRow.class_id == class_id)).all())
            rows = []
            for resource_id in resource_ids:
                row = ReferralRow(id=_next_id(existing, f"{class_id}-ref"), class_id=class_id, student_id=student_id,
                                  instructor_id=instructor_id, resource_id=resource_id, message=message,
                                  created_at=at)
                existing.append(row.id)
                session.add(row)
                self._add_log(session, class_id=class_id, actor_id=instructor_id, actor_role="instructor",
                              action="referral", student_id=student_id, week_id=None, old_values=None,
                              new_values={"resource_ids": [resource_id], "message": message}, at=at)
                rows.append(row)
            session.commit()
            return [_row_to_dict(r, _REFERRAL_FIELDS) for r in rows]

    def list_referrals(self, class_id: str, student_id: str | None = None) -> list[dict]:
        """Newest first."""
        with self._lock, self._session() as session:
            query = select(ReferralRow).where(ReferralRow.class_id == class_id)
            if student_id:
                query = query.where(ReferralRow.student_id == student_id)
            return [_row_to_dict(r, _REFERRAL_FIELDS) for r in session.scalars(query.order_by(ReferralRow.pk.desc()))]

    def get_show_focus(self, class_id: str) -> bool:
        with self._lock, self._session() as session:
            return bool(self._get_or_create_league_row(session, class_id).show_focus)

    def set_show_focus(self, class_id: str, value: bool, *, actor_id: str, at: str) -> bool:
        with self._lock, self._session() as session:
            row = self._get_or_create_league_row(session, class_id)
            old = bool(row.show_focus)
            row.show_focus = value
            self._add_log(session, class_id=class_id, actor_id=actor_id, actor_role="instructor",
                          action="settings.show_focus", student_id="", week_id=None,
                          old_values={"show_focus": old}, new_values={"show_focus": value}, at=at)
            session.commit()
            return value

    def has_focus_ack(self, class_id: str, student_id: str, factor_key: str, week: int) -> bool:
        with self._lock, self._session() as session:
            return session.scalar(select(FocusAckRow.pk).where(
                FocusAckRow.class_id == class_id, FocusAckRow.student_id == student_id,
                FocusAckRow.factor_key == factor_key, FocusAckRow.week == week).limit(1)) is not None

    def add_focus_ack(self, class_id: str, student_id: str, factor_key: str, week: int) -> None:
        if self.has_focus_ack(class_id, student_id, factor_key, week):
            return
        with self._lock, self._session() as session:
            session.add(FocusAckRow(class_id=class_id, student_id=student_id, factor_key=factor_key, week=week))
            session.commit()

    # commitment settings

    def get_commitment_settings(self, class_id: str) -> dict:
        with self._lock, self._session() as session:
            row = session.get(CommitmentSettingsRow, class_id)
            if row is None:
                row = _new_settings_row(class_id)
                session.add(row)
                session.commit()
            return _settings_dict(row)

    def save_commitment_settings(self, class_id: str, patch: dict) -> dict:
        with self._lock, self._session() as session:
            row = session.get(CommitmentSettingsRow, class_id)
            if row is None:
                row = _new_settings_row(class_id)
                session.add(row)
            for key in ("credits", "class_time"):
                if key in patch:
                    setattr(row, key, patch[key])
            if patch.get("study_ratio") is not None:
                row.study_ratio = patch["study_ratio"]
            if patch.get("activity_types") is not None:
                row.activity_types = [dict(t) for t in patch["activity_types"]]
            session.commit()
            session.refresh(row)
            return _settings_dict(row)

    # commitments

    def list_baselines(self, class_id: str) -> list[dict]:
        with self._lock, self._session() as session:
            rows = session.scalars(
                select(BaselineRow).where(BaselineRow.class_id == class_id).order_by(BaselineRow.pk)
            ).all()
            return [_row_to_dict(r, _BASELINE_FIELDS) for r in rows]

    def list_weekly_updates(self, class_id: str) -> list[dict]:
        with self._lock, self._session() as session:
            rows = session.scalars(
                select(WeeklyUpdateRow)
                .where(WeeklyUpdateRow.class_id == class_id, WeeklyUpdateRow.superseded_by.is_(None))
                .order_by(WeeklyUpdateRow.pk)
            ).all()
            return [_row_to_dict(r, _UPDATE_FIELDS) for r in rows]

    def get_commitments(self, class_id: str, student_id: str) -> dict:
        with self._lock, self._session() as session:
            baselines = session.scalars(
                select(BaselineRow)
                .where(BaselineRow.class_id == class_id, BaselineRow.student_id == student_id,
                       BaselineRow.status != "superseded")
                .order_by(BaselineRow.pk)
            ).all()
            approved = [b for b in baselines if b.status == "approved"]
            baseline = _row_to_dict(baselines[-1], _BASELINE_FIELDS) if baselines else None
            active_baseline = _row_to_dict(approved[-1], _BASELINE_FIELDS) if approved else None
            updates = session.scalars(self._student_live_updates(class_id, student_id)).all()
            history = session.scalars(
                select(BaselineRow).where(BaselineRow.class_id == class_id, BaselineRow.student_id == student_id)
                .order_by(BaselineRow.pk)
            ).all()
            return {"baseline": baseline, "activeBaseline": active_baseline,
                    "weeklyUpdates": [_row_to_dict(u, _UPDATE_FIELDS) for u in updates],
                    "baselines": [_row_to_dict(b, _BASELINE_FIELDS) for b in history]}

    def save_baseline(self, *, class_id: str, student_id: str, hours: dict, submitted_at: str,
                      actor_id: str | None = None) -> dict:
        with self._lock, self._session() as session:
            previous = session.scalars(
                select(BaselineRow).where(BaselineRow.class_id == class_id, BaselineRow.student_id == student_id,
                                          BaselineRow.status != "superseded").order_by(BaselineRow.pk.desc())
            ).first()
            existing_ids = session.scalars(
                select(BaselineRow.id).where(BaselineRow.class_id == class_id)
            ).all()
            row = BaselineRow(
                id=_next_id(list(existing_ids), f"{class_id}-b"), class_id=class_id, student_id=student_id,
                **_hours_columns(hours, study=True), status="pending", effective_from_week=None,
                submitted_at=submitted_at, decided_by=None, decided_at=None, message=None,
            )
            session.add(row)
            if previous is not None and previous.status == "pending":
                # A new submission replaces the one still waiting, so the queue holds one per student.
                previous.status = "superseded"
            self._add_log(session, class_id=class_id, actor_id=actor_id or student_id, actor_role="student",
                          action="baseline.submit",
                          student_id=student_id, week_id=None,
                          old_values=self._hours_dict(previous) if previous else None,
                          new_values=self._hours_dict(row), at=submitted_at)
            session.commit()
            return _row_to_dict(row, _BASELINE_FIELDS)

    def save_weekly_update(self, *, class_id: str, student_id: str, week_id: str, week_number: int,
                           hours: dict, entered_at: str, actor_id: str | None = None) -> dict:
        with self._lock, self._session() as session:
            before = self._hours_in_effect(session, class_id, student_id, week_number)
            current = session.scalar(
                select(WeeklyUpdateRow).where(
                    WeeklyUpdateRow.class_id == class_id, WeeklyUpdateRow.student_id == student_id,
                    WeeklyUpdateRow.week_number == week_number, WeeklyUpdateRow.reversed_at.is_(None),
                    WeeklyUpdateRow.superseded_by.is_(None),
                )
            )
            existing_ids = session.scalars(
                select(WeeklyUpdateRow.id).where(WeeklyUpdateRow.class_id == class_id)
            ).all()
            row = WeeklyUpdateRow(
                id=_next_id(list(existing_ids), f"{class_id}-u"), class_id=class_id, student_id=student_id,
                week_id=week_id, week_number=week_number, reversed_by=None, reversed_at=None,
                **_hours_columns(hours), entered_at=entered_at,
            )
            session.add(row)
            if current is not None:
                # Keep the earlier value (hidden from listings) so a reversal can restore it.
                current.superseded_by = row.id
            applies = before["source"] in ("baseline", "weekly")
            self._add_log(session, class_id=class_id, actor_id=actor_id or student_id, actor_role="student",
                          action="weekly.set",
                          student_id=student_id, week_id=week_id,
                          old_values=self._weekly_values(before["hours"]) if applies else None,
                          new_values=self._hours_dict(row), at=entered_at)
            session.commit()
            session.refresh(row)
            return _row_to_dict(row, _UPDATE_FIELDS)

    def list_pending_baselines(self, class_id: str) -> list[dict]:
        with self._lock, self._session() as session:
            rows = session.scalars(
                select(BaselineRow)
                .where(BaselineRow.class_id == class_id, BaselineRow.status == "pending")
                .order_by(BaselineRow.pk)
            ).all()
            return [_row_to_dict(r, _BASELINE_FIELDS) for r in rows]

    def decide_baseline(self, *, class_id: str, baseline_id: str, status: str, effective_from_week: int | None,
                        decided_by: str, decided_at: str, message: str | None = None) -> dict:
        with self._lock, self._session() as session:
            row = session.scalar(
                select(BaselineRow).where(BaselineRow.class_id == class_id, BaselineRow.id == baseline_id)
            )
            if row is None:
                raise KeyError(baseline_id)
            if row.status != "pending":
                raise ValueError(f"Baseline '{baseline_id}' has already been decided.")
            old_values = None
            if status == "approved":
                previously_approved = session.scalars(
                    select(BaselineRow).where(
                        BaselineRow.class_id == class_id, BaselineRow.student_id == row.student_id,
                        BaselineRow.status == "approved",
                    )
                ).all()
                if previously_approved:
                    old_values = self._hours_dict(previously_approved[-1])
                for prior in previously_approved:
                    prior.status = "superseded"
                row.effective_from_week = effective_from_week
            row.status = status
            row.decided_by = decided_by
            row.decided_at = decided_at
            row.message = message or None
            new_values = self._hours_dict(row)
            if status == "approved":
                new_values["effective_from_week"] = effective_from_week
            if message:
                new_values["message"] = message
            self._add_log(session, class_id=class_id, actor_id=decided_by, actor_role="instructor",
                          action="baseline.approve" if status == "approved" else "baseline.reject",
                          student_id=row.student_id, week_id=None, old_values=old_values,
                          new_values=new_values, at=decided_at)
            session.commit()
            session.refresh(row)
            return _row_to_dict(row, _BASELINE_FIELDS)

    def reverse_weekly_update(self, *, class_id: str, update_id: str, reversed_by: str, reversed_at: str) -> dict:
        with self._lock, self._session() as session:
            row = session.scalar(
                select(WeeklyUpdateRow).where(WeeklyUpdateRow.class_id == class_id, WeeklyUpdateRow.id == update_id)
            )
            if row is None:
                raise KeyError(update_id)
            if row.reversed_at:
                raise ValueError(f"Weekly update '{update_id}' has already been reversed.")
            if row.superseded_by:
                raise ValueError(f"Weekly update '{update_id}' was replaced by a later edit.")
            old_values = self._hours_dict(row)
            row.reversed_by = reversed_by
            row.reversed_at = reversed_at
            # Restore the value this update had replaced, if any.
            replaced = session.scalar(
                select(WeeklyUpdateRow).where(WeeklyUpdateRow.class_id == class_id,
                                              WeeklyUpdateRow.superseded_by == row.id)
            )
            if replaced is not None:
                replaced.superseded_by = None
            now = self._hours_in_effect(session, class_id, row.student_id, row.week_number)
            self._add_log(session, class_id=class_id, actor_id=reversed_by, actor_role="instructor",
                          action="weekly.reverse",
                          student_id=row.student_id, week_id=row.week_id, old_values=old_values,
                          new_values=self._weekly_values(now["hours"]), at=reversed_at)
            session.commit()
            session.refresh(row)
            return _row_to_dict(row, _UPDATE_FIELDS)

    # notes

    def add_note(self, *, class_id: str, student_id: str, author_id: str, author_role: str, body: str,
                 goal_agreed: str | None, week_id: str | None, at: str) -> dict:
        with self._lock, self._session() as session:
            existing_ids = session.scalars(select(NoteRow.id)).all()
            row = NoteRow(id=_next_id(list(existing_ids), "n"), instructor_id=author_id, author_role=author_role,
                          class_id=class_id, student_id=student_id, body=body, goal_agreed=goal_agreed or None,
                          created_at=at)
            session.add(row)
            # The log records that a note exists, never its text or goal.
            self._add_log(session, class_id=class_id, actor_id=author_id, actor_role=author_role,
                          action="note.add", student_id=student_id, week_id=week_id, old_values=None,
                          new_values=None, at=at)
            session.commit()
            return _row_to_dict(row, _NOTE_FIELDS)

    @staticmethod
    def _note_query(class_id: str, student_id: str, note_id: str):
        return select(NoteRow).where(NoteRow.class_id == class_id, NoteRow.student_id == student_id,
                                     NoteRow.id == note_id)

    def get_note(self, class_id: str, student_id: str, note_id: str) -> dict | None:
        with self._lock, self._session() as session:
            row = session.scalar(self._note_query(class_id, student_id, note_id))
            return None if row is None else _row_to_dict(row, _NOTE_FIELDS)

    def mark_goal_met(self, *, class_id: str, student_id: str, note_id: str, actor_id: str, actor_role: str,
                      week_id: str | None, at: str) -> dict:
        """Raises KeyError for an unknown note and ValueError when it has no goal or the goal is already met."""
        with self._lock, self._session() as session:
            row = session.scalar(self._note_query(class_id, student_id, note_id))
            if row is None:
                raise KeyError(note_id)
            if not row.goal_agreed:
                raise ValueError("This note has no goal to mark as met.")
            if row.goal_met_at:
                raise ValueError("This goal is already marked as met.")
            row.goal_met_at = at
            self._add_log(session, class_id=class_id, actor_id=actor_id, actor_role=actor_role,
                          action="note.goal_met", student_id=student_id, week_id=week_id, old_values=None,
                          new_values=None, at=at)
            session.commit()
            return _row_to_dict(row, _NOTE_FIELDS)

    def list_notes(self, class_id: str, student_id: str | None = None) -> list[dict]:
        with self._lock, self._session() as session:
            query = select(NoteRow).where(NoteRow.class_id == class_id)
            if student_id:
                query = query.where(NoteRow.student_id == student_id)
            rows = session.scalars(query.order_by(NoteRow.pk)).all()
            return [_row_to_dict(r, _NOTE_FIELDS) for r in rows]
