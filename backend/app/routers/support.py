"""Class view and digest for the instructor. Tag: support. Nothing here is stored."""

from __future__ import annotations

import math

from fastapi import APIRouter, Depends, HTTPException, Query

from app import support
from app.auth import Caller, instructor_id_of, require_instructor
from app.commitments import minimums, reported, resolve_week, weekly_total
from app.deps import get_ctx, need_class, own_class
from app.models import ClassView, StaffDigest, SupportReport
from app.routers.notes import note_view
from app.routers.resources import referrals_of
from app.scoring import pass_mark
from app.service import class_bands, class_support, evaluation_week_number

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


@router.get("/classes/{classId}/students", response_model=ClassView, responses={401: {}, 403: {}, 404: {}, 422: {}})
def get_class_view(classId: str, week: int | None = WeekQuery,
                   caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    snap = own_class(ctx, caller, classId)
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


def _digest_group(ctx, snap, klass, week: int) -> dict:
    class_time = ctx.store.get_commitment_settings(klass.id)["class_time"]
    now = class_support(snap, class_time, week)
    before = {r["student"].id: r for r in class_support(snap, class_time, week - 1)} if week > 1 else {}
    notes: dict[str, int] = {}
    for n in ctx.store.list_notes(klass.id):
        notes[n["student_id"]] = notes.get(n["student_id"], 0) + 1
    referrals: dict[str, int] = {}
    for ref in ctx.store.list_referrals(klass.id):
        referrals[ref["student_id"]] = referrals.get(ref["student_id"], 0) + 1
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
            "notes": notes.get(sid, 0), "referrals": referrals.get(sid, 0)}))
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
        groups.append(_digest_group(ctx, snap, klass,
                                    week if week is not None else evaluation_week_number(snap)))
    return {"groups": groups}


# ---- Individual support report (spec 9.5) ----


def _hours_categories(hours: dict, class_time: float | None, types: dict[str, str]) -> list[dict]:
    rows = [
        ("class_time", "Class time, this class", class_time or 0),
        ("study_this", "Study for this class", hours["study_this"]),
        ("other_class_time", "Class time, other classes", sum(c["class_time"] for c in hours["other_classes"])),
        ("study_other", "Study for other classes", hours["study_other"]),
        ("work", "Work", hours["work"]),
        ("childcare", "Child care", hours["childcare"]),
        ("eldercare", "Elder care", hours["eldercare"]),
    ]
    rows += [(f"activity_{a['type']}", types.get(a["type"], a["type"]), a["hours"]) for a in hours["activities"]]
    return [{"key": k, "label": label, "hours": h} for k, label, h in rows]


def _schedule(student) -> dict | None:
    if not student.schedule:
        return None
    return {"credits": sum(c.credits for c in student.schedule),
            "courses": [{"name": c.name, "credits": c.credits} for c in student.schedule]}


def _context(ctx, class_id: str, student, week: int) -> dict:
    student_id = student.id
    comm = ctx.store.get_commitments(class_id, student_id)
    settings = ctx.store.get_commitment_settings(class_id)
    resolved = resolve_week(comm["baselines"], comm["weeklyUpdates"], week)
    messages = [{"body": b["message"], "at": b.get("decided_at")} for b in comm["baselines"] if b.get("message")]
    if not reported(resolved["source"]):
        return {"reported": False, "schedule": _schedule(student), "totalHours": None, "categories": [], "activities": [], "otherClasses": [],
                "studyPlan": None, "messages": messages}
    hours = resolved["hours"]
    types = {t["id"]: t["label"] for t in settings["activity_types"]}
    mins = minimums(hours, settings["study_ratio"], settings["credits"]) if settings["credits"] is not None else None
    return {
        "reported": True, "schedule": _schedule(student), "totalHours": weekly_total(hours, settings["class_time"]),
        "categories": _hours_categories(hours, settings["class_time"], types),
        "activities": [{"type": a["type"], "label": types.get(a["type"], a["type"]), "hours": a["hours"]}
                       for a in hours["activities"]],
        "otherClasses": hours["other_classes"],
        "studyPlan": {"thisHours": hours["study_this"], "thisMinimum": mins["this"] if mins else None,
                      "otherHours": hours["study_other"], "otherMinimum": mins["other"] if mins else None},
        "messages": messages,
    }


def _factor_rows(result: support.Support, per_week: dict[int, dict], everyone: list[dict], week: int) -> list[dict]:
    rows = []
    for f in result.factors:
        same_band = sum(any(g.key == f.key and g.band == f.band for g in r["support"].factors) for r in everyone)
        recent = []
        for w in range(max(1, week - 5), week + 1):
            if w in per_week:
                g = next(x for x in per_week[w]["support"].factors if x.key == f.key)
                recent.append({"week": w, "value": None if g.band == support.NOT_REPORTED else g.value})
        rows.append({
            "key": f.key, "label": f.label, "opposite": f.opposite, "band": f.band,
            "bandLabel": support.BAND_NAMES[f.band], "code": f.code, "value": f.value, "unit": f.unit,
            "baseline": f"{f.label}: {support.BAND_NAMES[f.band]} · {same_band} of {len(everyone)} students",
            "recent": recent})
    return rows


@router.get("/classes/{classId}/students/{studentId}/support", response_model=SupportReport,
            responses={401: {}, 403: {}, 404: {}, 422: {}})
def get_support_report(classId: str, studentId: str,
                       week: int | None = Query(default=None, ge=1, le=16,
                                                description="Defaults to the class's evaluation week."),
                       caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    snap = own_class(ctx, caller, classId)
    student = next((s for s in snap.students if s.id == studentId and s.active), None)
    if student is None:
        raise HTTPException(status_code=404, detail="That student is not in this class.")
    latest = evaluation_week_number(snap)
    week = latest if week is None else week
    if week > latest:
        raise HTTPException(status_code=422, detail=f"Choose a week from 1 to {latest}.")
    if (student.joined_week or 1) > week:
        raise HTTPException(status_code=422, detail=f"{student.display_name} joined after week {week}.")
    class_time = ctx.store.get_commitment_settings(classId)["class_time"]
    everyone = class_support(snap, class_time, week)
    mine = next(r for r in everyone if r["student"].id == studentId)
    per_week = {week: mine}
    for w in range(1, week):
        rows = class_support(snap, class_time, w, only=studentId)
        if rows:
            per_week[w] = rows[0]
    result = mine["support"]
    level = result.level
    focus = result.focus_area
    return {
        "classId": classId, "studentId": studentId, "displayName": student.display_name, "week": week,
        "level": _level_view(level), "focusArea": _focus_view(result),
        "focusText": ("No level this week: no entries yet" if level is None
                      else focus.label if focus else support.NO_FOCUS_AREA),
        "moveUp": support.move_up(result.factors, pass_mark(class_bands(snap))) if level else None,
        "forecast": mine["forecast"], "factors": _factor_rows(result, per_week, everyone, week),
        "legend": [{"key": k, "label": label, "text": text} for k, label, text in support.legend()],
        "context": _context(ctx, classId, student, week),
        "history": [{"week": w, "level": _level_view(r["support"].level),
                     "focusArea": r["support"].focus_area.label if r["support"].focus_area else None}
                    for w, r in sorted(per_week.items())],
        "notes": [note_view(n) for n in reversed(ctx.store.list_notes(classId, studentId))],
        "referrals": referrals_of(ctx, classId, studentId),
    }
