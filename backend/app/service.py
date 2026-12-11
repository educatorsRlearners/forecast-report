"""Snapshot cache + shared score helpers."""

from __future__ import annotations

import math
import threading
from collections.abc import Callable
from dataclasses import replace
from datetime import UTC, date, datetime

from app import support
from app.commitments import (
    apply_floors,
    reported,
    resolve_week,
    weekly_total,
    workload_band,
)
from app.datasource import DataSource, Snapshot, SourceUnavailable
from app.errors import ClassNotFound, RefreshTooSoon
from app.forecast import MIN_SCORED_WEEKS, TERM_WEEKS, Forecaster, SimpleProjection
from app.models import Issue, Week
from app.scoring import (
    DEFAULT_SCORE_RANGES,
    build_progress,
    movement,
    normalise_weights,
    pass_mark,
    score_range_index,
    score_range_label,
    score_range_view,
    score_student,
    term_to_date_score,
)

CACHE_TTL_SECONDS = 60
REFRESH_COOLDOWN_SECONDS = 10
COMPLETE_WEEK_SHARE = 0.8  # a week is "complete" once it has this share of the busiest week's entries

Clock = Callable[[], float]


def _is_non_numeric(score) -> bool:
    return not isinstance(score, (int, float)) or (isinstance(score, float) and math.isnan(score))


def data_check(students, entries) -> list[Issue]:
    ids = {s.id for s in students}
    issues = []
    for e in entries:
        if e.student_id not in ids:
            issues.append(Issue(level="error", where=e.id, message=f'Unknown student ID "{e.student_id}"'))
        elif _is_non_numeric(e.earned):
            issues.append(Issue(level="error", where=e.id, message=f"Non-numeric score for {e.student_id}"))
        elif e.possible is not None and e.earned > e.possible:
            issues.append(Issue(level="warning", where=e.id,
                                message=f"{e.student_id}: {e.earned:g} earned of {e.possible:g} possible"))
    return issues


def latest_complete_week_id(snapshot: Snapshot) -> str | None:
    counts: dict[str, int] = {}
    for e in snapshot.entries:
        counts[e.week_id] = counts.get(e.week_id, 0) + 1
    if not counts:
        return snapshot.weeks[0].id if snapshot.weeks else None
    peak = max(counts.values())
    complete = [w for w in snapshot.weeks if counts.get(w.id, 0) >= peak * COMPLETE_WEEK_SHARE]
    any_weeks = [w for w in snapshot.weeks if w.id in counts]
    pool = complete or any_weeks
    return pool[-1].id if pool else None


def evaluation_week_number(snapshot: Snapshot) -> int:
    wid = latest_complete_week_id(snapshot)
    week = next((w for w in snapshot.weeks if w.id == wid), None)
    return week.week_number if week else snapshot.weeks[0].week_number


def active_baseline(baselines: list[dict], student_id: str) -> dict | None:
    """The latest approved baseline for a student: what actually counts
    towards their score right now. A newer pending/rejected submission
    never displaces it until an instructor approves it."""
    approved = [b for b in baselines if b["student_id"] == student_id and b["status"] == "approved"]
    return approved[-1] if approved else None


def calendar_week_number(weeks: list[Week], now: float) -> int | None:
    """Which week today falls in, by calendar date. Clamped to the term's
    first/last week when today is outside it (e.g. seeded demo terms)."""
    if not weeks:
        return None
    today = datetime.fromtimestamp(now, tz=UTC).date()
    for w in weeks:
        if date.fromisoformat(w.start_date) <= today <= date.fromisoformat(w.end_date):
            return w.week_number
    first, last = weeks[0], weeks[-1]
    if today < date.fromisoformat(first.start_date):
        return first.week_number
    return last.week_number


def editable_week_numbers(weeks: list[Week], now: float) -> list[int]:
    """The current and previous calendar week: the only weeks a student may edit."""
    current = calendar_week_number(weeks, now)
    if current is None:
        return []
    numbers = {w.week_number for w in weeks}
    return sorted(n for n in (current - 1, current) if n in numbers)


def class_score_ranges(snapshot: Snapshot) -> list[dict]:
    return snapshot.settings.get("score_ranges") or DEFAULT_SCORE_RANGES


def class_weights(snapshot: Snapshot) -> dict:
    defaults = {c.key: c.default_weight for c in snapshot.criteria}
    return normalise_weights(snapshot.settings.get("weights") or defaults)


def _criteria_view(snapshot: Snapshot) -> list[dict]:
    return [{"key": c.key, "label": c.label} for c in snapshot.criteria]


def _entries_by_student_week(snapshot: Snapshot) -> dict[str, dict[str, list]]:
    grouped: dict[str, dict[str, list]] = {}
    for e in snapshot.entries:
        grouped.setdefault(e.student_id, {}).setdefault(e.week_id, []).append(
            {"criterion_key": e.criterion_key, "earned": e.earned, "possible": e.possible})
    return grouped


def weekly_results(snapshot: Snapshot, student, up_to_week: int, grouped: dict | None = None) -> dict[int, dict]:
    """score_student's output for each week up to `up_to_week` in which the student has entries.
    Weeks before the student joined, or with no entries, are left out (never scored as 0)."""
    by_week = (grouped if grouped is not None else _entries_by_student_week(snapshot)).get(student.id, {})
    weights = class_weights(snapshot)
    criteria = _criteria_view(snapshot)
    joined = getattr(student, "joined_week", 1) or 1
    return {w.week_number: score_student(entries=by_week[w.id], criteria=criteria, weights=weights)
            for w in snapshot.weeks if joined <= w.week_number <= up_to_week and w.id in by_week}


FORECASTER: Forecaster = SimpleProjection()  # the method behind the forecast; a test can swap it
FORECAST_CAPTION = ("A projection from your scores so far this term, assuming things carry on as they are. "
                    "It is not a prediction about you, and it changes as you go.")


def forecast_unavailable_message(scored_weeks: int) -> str:
    """Counts the scored weeks still needed, so it never names a week already past."""
    n = max(MIN_SCORED_WEEKS - scored_weeks, 1)
    return f"Forecast available after {n} more {'week' if n == 1 else 'weeks'} of scores"


def forecast_view(weekly: dict[int, dict], week: int, score_ranges: list[dict], term_score_range: dict | None) -> dict:
    """The forecast as the student sees it: a score range or a message, never a number.
    In the last week it is replaced by the final term-to-date score range."""
    if week >= TERM_WEEKS and term_score_range is not None:
        label = f"Final score range: {term_score_range['label']}"
        return {"state": "final", "label": label, "message": None, "caption": None}
    scores = {w: r["score"] for w, r in weekly.items() if r["score"] is not None and w <= week}
    result = FORECASTER.forecast(scores, week, score_ranges)
    if result.low_score_range is None or result.high_score_range is None:
        return {"state": "unavailable", "label": None, "message": forecast_unavailable_message(len(scores)), "caption": None}
    low, high = score_ranges[result.low_score_range], score_ranges[result.high_score_range]
    label = score_range_label(low) if low == high else f"{low['lower']}-{high['upper']}"
    return {"state": "available", "label": f"{label} likely", "message": None, "caption": FORECAST_CAPTION}


def student_progress(snapshot: Snapshot, student, week: int) -> dict:
    weekly = weekly_results(snapshot, student, week)
    score_ranges = class_score_ranges(snapshot)
    body = build_progress(weekly=weekly, week=week, criteria=_criteria_view(snapshot), weights=class_weights(snapshot),
                          score_ranges=score_ranges)
    return {"classId": snapshot.class_id, "studentId": student.id, **body,
            "forecast": forecast_view(weekly, week, score_ranges, body["scoreRange"])}


def score_range_distribution(snapshot: Snapshot, week: int, caller_student_id: str | None = None) -> dict:
    """Anonymous counts per score range as of `week`. Nothing here identifies a student."""
    score_ranges = class_score_ranges(snapshot)
    counts = [0] * len(score_ranges)
    no_score = 0
    own: int | None = None
    grouped = _entries_by_student_week(snapshot)
    for s in snapshot.students:
        if not s.active:
            continue
        i = score_range_index(score_ranges, term_to_date_score(weekly_results(snapshot, s, week, grouped), week))
        if i is None:
            no_score += 1
        else:
            counts[i] += 1
        if s.id == caller_student_id:
            own = i
    out = {
        "classId": snapshot.class_id,
        "week": week,
        "scoreRanges": [{"label": score_range_label(b), "lower": b["lower"], "upper": b["upper"], "count": counts[i]}
                  for i, b in reversed(list(enumerate(score_ranges)))],
        "noScore": no_score,
    }
    if caller_student_id is not None:
        out["yourScoreRange"] = None if own is None else score_range_label(score_ranges[own])
    return out


def _student_data(snapshot: Snapshot, student, week: int, grouped: dict, weekly: dict[int, dict],
                  week_of: dict[str, int], hours: float | None) -> support.StudentData:
    tallies: dict[str, list] = {}  # key -> [earned, possible, latest week, weekly possible]
    entry_weeks: set[int] = set()
    for week_id, rows in grouped.get(student.id, {}).items():
        n = week_of.get(week_id)
        if n is None or n > week:
            continue
        entry_weeks.add(n)
        for e in rows:
            if e["earned"] is None or e["possible"] is None:
                continue
            t = tallies.setdefault(e["criterion_key"], [0, 0, 0, 0])
            t[0] += e["earned"]
            t[1] += e["possible"]
            if n >= t[2]:
                t[2], t[3] = n, e["possible"]
    return support.StudentData(
        weekly_scores={w: r["score"] for w, r in weekly.items() if r["score"] is not None},
        tallies={k: support.Tally(t[0], t[1], t[3]) for k, t in tallies.items()},
        entry_weeks=frozenset(entry_weeks), joined_week=getattr(student, "joined_week", 1) or 1, hours=hours)


def _approval_status(snapshot: Snapshot, student_id: str) -> str:
    rows = [b["status"] for b in snapshot.baselines if b["student_id"] == student_id]
    if not rows:
        return "none"
    return "approved" if rows[-1] == "superseded" else rows[-1]


def class_support(snapshot: Snapshot, class_time: float | None, week: int, only: str | None = None) -> list[dict]:
    """One row per active student who has joined by `week`: score, score range, movement, forecast, support
    (level, focus area) and workload. A week in which nobody has entries has no score and no level."""
    score_ranges = class_score_ranges(snapshot)
    mark = pass_mark(score_ranges)
    grouped = _entries_by_student_week(snapshot)
    week_of = {w.id: w.week_number for w in snapshot.weeks}
    class_weeks = {week_of[e.week_id] for e in snapshot.entries if e.week_id in week_of}
    has_data = week in class_weeks
    rows = []
    for s in snapshot.students:
        if not s.active or (getattr(s, "joined_week", 1) or 1) > week or only not in (None, s.id):
            continue
        mine = [b for b in snapshot.baselines if b["student_id"] == s.id]
        resolved = resolve_week(mine, [u for u in snapshot.weekly_updates if u["student_id"] == s.id], week)
        hours = weekly_total(resolved["hours"], class_time) if reported(resolved["source"]) else None
        weekly = weekly_results(snapshot, s, week, grouped)
        result = support.evaluate(_student_data(snapshot, s, week, grouped, weekly, week_of, hours),
                                  class_weeks, week, mark)
        score = term_to_date_score(weekly, week) if has_data else None
        if not has_data:
            result = support.unreported(result)
        before = term_to_date_score(weekly, week - 1) if week > 1 else None
        rows.append({
            "student": s, "score": score, "score_range": score_range_view(score_ranges, score),
            "movement": movement(score_ranges, score, before) if week > 1 and has_data else None,
            "forecast": forecast_view(weekly, week, score_ranges, score_range_view(score_ranges, score)),
            "support": result, "hours": hours,
            "workload": workload_band(hours) if hours is not None else "not_reported",
            "approval": _approval_status(snapshot, s.id)})
    return rows


class LeagueService:
    def __init__(self, source: DataSource, store, clock: Clock,
                 ttl: float = CACHE_TTL_SECONDS, cooldown: float = REFRESH_COOLDOWN_SECONDS):
        self.source = source
        self.store = store
        self._clock = clock
        self._ttl = ttl
        self._cooldown = cooldown
        self._cache: dict[str, Snapshot] = {}
        self._last_refresh: dict[str, float] = {}
        self._lock = threading.RLock()

    def _now_ms(self) -> int:
        return int(self._clock() * 1000)

    def has_class(self, class_id: str) -> bool:
        try:
            return any(c.id == class_id for c in self.source.list_classes())
        except SourceUnavailable:
            return class_id in self._cache

    def cached(self, class_id: str) -> Snapshot | None:
        return self._cache.get(class_id)

    def snapshot(self, class_id: str, *, force: bool = False) -> Snapshot:
        with self._lock:
            cached = self._cache.get(class_id)
            if cached and not force and (self._clock() - cached.at) < self._ttl:
                return cached
            try:
                fresh = self._read(class_id)
            except SourceUnavailable:
                if cached is None:
                    raise
                stale = replace(cached, stale=True)
                self._cache[class_id] = stale
                return stale
            self._cache[class_id] = fresh
            return fresh

    def invalidate(self, class_id: str) -> None:
        """Drop the cached snapshot so the next read sees fresh store writes."""
        with self._lock:
            self._cache.pop(class_id, None)

    def refresh(self, class_id: str) -> Snapshot:
        with self._lock:
            now = self._clock()
            last = self._last_refresh.get(class_id)
            if last is not None and now - last < self._cooldown:
                raise RefreshTooSoon(math.ceil(self._cooldown - (now - last)))
            self._last_refresh[class_id] = now
            return self.snapshot(class_id, force=True)

    def _with_floors(self, class_id: str, students, baselines: list[dict], updates: list[dict]):
        """Raise every student's stored hours to the Carnegie minimums (spec §5.3)."""
        settings = self.store.get_commitment_settings(class_id)
        by_student = {s.id: s for s in students}
        fixed_b = {r["id"]: r for sid in by_student for r in apply_floors(
            [x for x in baselines if x["student_id"] == sid], [], settings, by_student[sid])[0]}
        fixed_u = {r["id"]: r for sid in by_student for r in apply_floors(
            [], [x for x in updates if x["student_id"] == sid], settings, by_student[sid])[1]}
        return ([fixed_b.get(r["id"], r) for r in baselines], [fixed_u.get(r["id"], r) for r in updates])

    def _read(self, class_id: str) -> Snapshot:
        classes = self.source.list_classes()
        klass = next((c for c in classes if c.id == class_id), None)
        if klass is None:
            raise ClassNotFound(class_id)
        students = self.source.list_students(class_id)
        criteria = sorted(self.source.list_criteria(class_id), key=lambda c: c.sort_order)
        weeks = sorted(self.source.list_weeks(klass.term_id), key=lambda w: w.week_number)
        entries = self.source.get_entries(class_id)
        baselines = self.store.list_baselines(class_id)
        updates = self.store.list_weekly_updates(class_id)
        baselines, updates = self._with_floors(class_id, students, baselines, updates)
        settings = self.store.get_league_settings(class_id)
        issues = data_check(students, entries)
        return Snapshot(at=self._clock(), class_id=class_id, students=students, criteria=criteria,
                        weeks=weeks, entries=entries, baselines=baselines, weekly_updates=updates,
                        settings=settings, issues=issues, stale=False)
