"""Class view and digest for the instructor. Tag: support. Nothing here is stored."""

from __future__ import annotations

import math

from fastapi import APIRouter, Depends, HTTPException, Query

from app import support
from app.auth import Caller, instructor_id_of, require_instructor
from app.deps import get_ctx, need_class
from app.models import ClassView, StaffDigest
from app.service import class_support, evaluation_week_number

router = APIRouter(tags=["support"])

WeekQuery = Query(default=None, ge=1, le=16, description="Week 1-16. Defaults to the latest complete week.")
EMPTY_DIGEST = "No students need a check-in this week"
STATUS_LABELS = {"new": "New", "still": "Still", "back_on_track": "Back on track"}
BACK_ON_TRACK_NOW = "Back on track this week."


def _level_view(level: str | None) -> dict | None:
    if level is None:
        return None
    return {"key": level, "label": support.LEVEL_LABELS[level], "code": support.LEVEL_CODES[level]}


def _focus_view(result: support.Support) -> dict | None:
    f = result.focus_area
    return None if f is None else {"key": f.key, "label": f.label, "goal": f.goal}


def _own_class(ctx, caller: Caller, class_id: str):
    snap = need_class(ctx, class_id)
    klass = next((c for c in ctx.db.list_classes() if c.id == class_id), None)
    if klass is None or klass.instructor_id != instructor_id_of(caller):
        raise HTTPException(status_code=403, detail="That class is not yours to read.")
    return snap


@router.get("/classes/{classId}/students", response_model=ClassView, responses={401: {}, 403: {}, 404: {}, 422: {}})
def get_class_view(classId: str, week: int | None = WeekQuery,
                   caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    snap = _own_class(ctx, caller, classId)
    week = week if week is not None else evaluation_week_number(snap)
    class_time = ctx.store.get_commitment_settings(classId)["class_time"]
    rows = [{
        "studentId": r["student"].id, "displayName": r["student"].display_name, "score": r["score"],
        "band": r["band"], "movement": r["movement"], "forecast": r["forecast"],
        "level": _level_view(r["support"].level), "focusArea": _focus_view(r["support"]),
        "workload": {"hours": r["hours"], "band": r["workload"]}, "approval": r["approval"],
    } for r in class_support(snap, class_time, week)]
    return {"classId": classId, "week": week, "students": rows}


def _now_text(factor: support.Factor) -> str:
    """What a focus area reads as once the student is back on track: the value for a percentage or
    score, a plain sentence for the others (a bare "0 weeks" would read as no progress)."""
    if factor.key in ("work_submitted", "attendance", "participation") and factor.exact is not None:
        return f"{factor.label.lower()} now {math.floor(factor.exact + 0.5)}%"
    return {
        "steady_progress": "weekly score no longer falling",
        "records_complete": "this week's work is recorded",
        "manageable_workload": "this week is under 50 hours",
        "on_track_to_pass": f"term score now {factor.value:g}, at or above the pass mark",
    }[factor.key]


def _progress_note(prior_row: dict | None, row: dict) -> str:
    """Back-on-track framing: last week's focus area and how it reads now, if there was one."""
    focus = prior_row["support"].focus_area if prior_row else None
    if focus is None:
        return BACK_ON_TRACK_NOW
    factor = next(f for f in row["support"].factors if f.key == focus.key)
    return f"Back on track: {_now_text(factor)}."


def _sort_key(status: str, row: dict) -> tuple:
    """Priority support, Support recommended, Check-in could help, then back on track;
    lowest term-to-date score first within a group, then name."""
    group = 3 if status == "back_on_track" else 3 - support.LEVEL_KEYS.index(row["support"].level)
    score = math.inf if row["score"] is None else row["score"]
    return (group, score, row["student"].display_name)


def _digest_group(ctx, snap, klass, instructor_id: str, week: int) -> dict:
    class_time = ctx.store.get_commitment_settings(klass.id)["class_time"]
    now = class_support(snap, class_time, week)
    before = {r["student"].id: r for r in class_support(snap, class_time, week - 1)} if week > 1 else {}
    notes: dict[str, int] = {}
    for n in ctx.store.list_notes(klass.id, None, instructor_id):
        notes[n["student_id"]] = notes.get(n["student_id"], 0) + 1
    listed = []
    for r in now:
        sid = r["student"].id
        prior = before.get(sid)
        status = support.digest_status(r["support"].level, prior["support"].level if prior else None,
                                       first_week=week == 1)
        if status is None:
            continue
        listed.append((_sort_key(status, r), {
            "studentId": sid, "displayName": r["student"].display_name, "classId": klass.id,
            "className": klass.name, "level": _level_view(r["support"].level),
            "focusArea": _focus_view(r["support"]), "status": status, "statusLabel": STATUS_LABELS[status],
            "progressNote": _progress_note(prior, r) if status == "back_on_track" else None,
            "notes": notes.get(sid, 0), "referrals": 0}))
    with_focus = sum(r["support"].focus_area is not None for r in now)
    return {"classId": klass.id, "className": klass.name, "week": week,
            "comparedWith": week - 1 if week > 1 else None,
            "header": f"{with_focus} of {len(now)} students have a focus area this week.",
            "message": None if listed else EMPTY_DIGEST,
            "rows": [row for _, row in sorted(listed, key=lambda item: item[0])]}


@router.get("/staff/digest", response_model=StaffDigest, responses={401: {}, 403: {}, 422: {}})
def get_digest(week: int | None = WeekQuery, caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    instructor_id = instructor_id_of(caller)
    groups = []
    for klass in ctx.db.list_classes(instructor_id):
        snap = need_class(ctx, klass.id)
        groups.append(_digest_group(ctx, snap, klass, instructor_id,
                                    week if week is not None else evaluation_week_number(snap)))
    return {"groups": groups}
