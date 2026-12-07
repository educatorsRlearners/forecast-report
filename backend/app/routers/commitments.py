"""Commitments: baselines, weekly updates, approval, class settings, time distributions. Tag: commitments."""

from __future__ import annotations

import re

from fastapi import APIRouter, Body, Depends, HTTPException, Query

from app.auth import Caller, get_caller, instructor_id_of, require_instructor
from app.commitments import (
    apply_floors,
    baseline_hours,
    distribution,
    reported,
    resolve_week,
    schedule_other_classes,
    schedule_view,
    validate_baseline,
    validate_weekly,
    weekly_total,
    workload_band,
)
from app.deps import get_ctx, need_class
from app.faults import maybe_fail_commitment
from app.models import (
    Baseline,
    BaselineDecisionRequest,
    ChangeLogEntry,
    CommitmentHoursInput,
    Commitments,
    CommitmentSettings,
    CommitmentSettingsPatch,
    PendingBaseline,
    StudentWeeklyUpdate,
    TimeDistribution,
    WeeklyHoursInput,
    WeeklyUpdate,
)
from app.service import calendar_week_number, editable_week_numbers

router = APIRouter()


def _require_self_if_student(caller: Caller, student_id: str, detail: str) -> None:
    """Instructors may read any student; a student may read only themselves."""
    if caller.role == "student" and caller.studentId != student_id:
        raise HTTPException(status_code=403, detail=detail)


def _require_the_student(caller: Caller, student_id: str, detail: str) -> None:
    """Only the named student may act (instructors may not)."""
    if caller.role != "student" or caller.studentId != student_id:
        raise HTTPException(status_code=403, detail=detail)


def _display_name_for(students_by_id: dict, student_id: str) -> str:
    student = students_by_id.get(student_id)
    return student.display_name if student else student_id


def _is_ready(settings: dict) -> bool:
    return settings["credits"] is not None and settings["class_time"] is not None


def _settings_payload(settings: dict) -> dict:
    return {**settings, "ready": _is_ready(settings)}


def _used_types(comm: dict) -> set[str]:
    """Activity types already on the student's entries: a hidden type stays usable there."""
    rows = [*comm["baselines"], *comm["weeklyUpdates"]]
    return {a["type"] for row in rows for a in row["activities"]}


def _floored(comm: dict, settings: dict, student) -> dict:
    """The student's stored rows raised to the Carnegie minimums, as every reader sees them."""
    rows = {k: comm[k] for k in ("baselines", "weeklyUpdates")}
    baselines, updates = apply_floors(rows["baselines"], rows["weeklyUpdates"], settings, student)
    by_id = {b["id"]: b for b in baselines}
    one = lambda b: by_id.get(b["id"], b) if b else b  # noqa: E731
    return {**comm, "baselines": baselines, "weeklyUpdates": updates,
            "baseline": one(comm["baseline"]), "activeBaseline": one(comm["activeBaseline"])}


def _commitments_payload(ctx, snap, student_id: str) -> dict:
    comm = ctx.store.get_commitments(snap.class_id, student_id)
    settings = ctx.store.get_commitment_settings(snap.class_id)
    class_time = settings["class_time"]
    student = next((s for s in snap.students if s.id == student_id), None)
    comm = _floored(comm, settings, student)
    by_week = []
    for w in snap.weeks:
        resolved = resolve_week(comm["baselines"], comm["weeklyUpdates"], w.week_number)
        counted = reported(resolved["source"])
        total = weekly_total(resolved["hours"], class_time) if counted else None
        by_week.append({"week_number": w.week_number, "hours": resolved["hours"], "source": resolved["source"],
                        "total": total, "band": workload_band(total) if total is not None else None})
    return {"studentId": student_id, "schedule": schedule_view(student) if student else None,
            "baseline": comm["baseline"], "activeBaseline": comm["activeBaseline"],
            "weeklyUpdates": comm["weeklyUpdates"], "byWeek": by_week,
            "editableWeeks": editable_week_numbers(snap.weeks, ctx.clock())}


@router.get("/classes/{classId}/commitments/settings", response_model=CommitmentSettings, tags=["commitments"],
            responses={401: {}, 403: {}, 404: {}})
def get_settings(classId: str, caller: Caller = Depends(get_caller), ctx=Depends(get_ctx)):
    snap = need_class(ctx, classId)
    if caller.role == "student" and not any(s.id == caller.studentId for s in snap.students):
        raise HTTPException(status_code=403, detail="You are not in this class.")
    return _settings_payload(ctx.store.get_commitment_settings(classId))


def _slug(label: str, taken: set[str]) -> str:
    base = re.sub(r"[^a-z0-9]+", "_", label.lower()).strip("_") or "type"
    slug, n = base, 2
    while slug in taken:
        slug, n = f"{base}_{n}", n + 1
    return slug


@router.patch("/classes/{classId}/commitments/settings", response_model=CommitmentSettings, tags=["commitments"],
              responses={401: {}, 403: {}, 404: {}, 422: {}})
def patch_settings(classId: str, body: CommitmentSettingsPatch,
                   caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    need_class(ctx, classId)
    current = ctx.store.get_commitment_settings(classId)
    patch = body.model_dump(exclude_unset=True)
    if body.activity_types is not None:
        existing = {t["id"] for t in current["activity_types"]}
        given = [t.id for t in body.activity_types if t.id is not None]
        if len(set(given)) != len(given) or not existing <= set(given) or not set(given) <= existing:
            raise HTTPException(status_code=422, detail="Keep every existing activity type: rename or hide it "
                                "instead of removing it, and do not repeat an id.")
        taken = set(existing)
        types = []
        for t in body.activity_types:
            tid = t.id or _slug(t.label, taken)
            taken.add(tid)
            types.append({"id": tid, "label": t.label.strip(), "hidden": t.hidden})
        patch["activity_types"] = types
    saved = ctx.store.save_commitment_settings(classId, patch)
    ctx.service.invalidate(classId)
    return _settings_payload(saved)


@router.get("/me/commitments", response_model=Commitments, tags=["commitments"],
            responses={401: {}, 403: {}})
def get_commitments(classId: str = Query(alias="classId"), studentId: str = Query(alias="studentId"),
                    caller: Caller = Depends(get_caller), ctx=Depends(get_ctx)):
    _require_self_if_student(caller, studentId, "A student may only read their own commitments.")
    snap = need_class(ctx, classId)
    return _commitments_payload(ctx, snap, studentId)


@router.put("/me/commitments/baseline", response_model=Commitments, tags=["commitments"],
            responses={401: {}, 403: {}, 404: {}, 409: {}, 422: {}})
def save_baseline(classId: str = Query(alias="classId"), studentId: str = Query(alias="studentId"),
                  body: CommitmentHoursInput = Body(...),
                  caller: Caller = Depends(get_caller), ctx=Depends(get_ctx)):
    _require_the_student(caller, studentId, "Only the student may submit their own baseline.")
    snap = need_class(ctx, classId)
    settings = ctx.store.get_commitment_settings(classId)
    if not _is_ready(settings):
        raise HTTPException(status_code=409, detail="Not ready yet: your instructor has not set this class's "
                            "credits and class time.")
    hours = body.model_dump()
    # The registrar's schedule is the truth for other classes and their credits, so the study floor follows it.
    registrar = schedule_other_classes(next((x for x in snap.students if x.id == studentId), None))
    if registrar is not None:
        hours["other_classes"] = registrar
    problems = validate_baseline(hours, settings, _used_types(ctx.store.get_commitments(classId, studentId)))
    if problems:
        raise HTTPException(status_code=422, detail=" ".join(problems))
    ctx.store.save_baseline(class_id=classId, student_id=studentId, hours=hours, actor_id=studentId,
                            submitted_at=ctx.now_iso())
    ctx.service.invalidate(classId)
    snap = need_class(ctx, classId)
    return _commitments_payload(ctx, snap, studentId)


@router.put("/me/commitments/weeks/{weekNumber}", response_model=Commitments, tags=["commitments"],
            responses={401: {}, 403: {}, 404: {}, 409: {}, 422: {}})
def save_weekly_update(weekNumber: int, classId: str = Query(alias="classId"), studentId: str = Query(alias="studentId"),
                       body: WeeklyHoursInput = Body(...),
                       caller: Caller = Depends(get_caller), ctx=Depends(get_ctx)):
    _require_the_student(caller, studentId, "Only the student may edit their own hours.")
    maybe_fail_commitment()
    snap = need_class(ctx, classId)
    week = next((w for w in snap.weeks if w.week_number == weekNumber), None)
    if week is None:
        raise HTTPException(status_code=404, detail="No such week.")
    editable = editable_week_numbers(snap.weeks, ctx.clock())
    if weekNumber not in editable:
        raise HTTPException(status_code=422,
                            detail=f"Only week {' or '.join(str(n) for n in editable)} can be edited right now.")
    comm = ctx.store.get_commitments(classId, studentId)
    if not reported(resolve_week(comm["baselines"], comm["weeklyUpdates"], weekNumber)["source"]):
        raise HTTPException(status_code=409, detail="There is no approved baseline for this week yet. "
                            "Weekly updates change an approved baseline.")
    hours = body.model_dump()
    registrar = schedule_other_classes(next((x for x in snap.students if x.id == studentId), None))
    if registrar is not None:  # other classes come from the registrar here too, so a week never drops them
        hours["other_classes"] = registrar
    carried = resolve_week(comm["baselines"], [], weekNumber)["hours"]  # the study plan carries over
    problems = validate_weekly({**hours, "study_this": carried["study_this"], "study_other": carried["study_other"]},
                               ctx.store.get_commitment_settings(classId), _used_types(comm))
    if problems:
        raise HTTPException(status_code=422, detail=" ".join(problems))
    ctx.store.save_weekly_update(class_id=classId, student_id=studentId, week_id=week.id, week_number=weekNumber,
                                 hours=hours, actor_id=studentId, entered_at=ctx.now_iso())
    ctx.service.invalidate(classId)
    snap = need_class(ctx, classId)
    return _commitments_payload(ctx, snap, studentId)


@router.get("/classes/{classId}/commitments/pending", response_model=list[PendingBaseline], tags=["commitments"],
            responses={401: {}, 403: {}})
def list_pending_baselines(classId: str, caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    snap = need_class(ctx, classId)
    students_by_id = {s.id: s for s in snap.students}
    class_time = ctx.store.get_commitment_settings(classId)["class_time"]
    out = []
    for b in ctx.store.list_pending_baselines(classId):
        total = weekly_total(baseline_hours(b), class_time)
        band = workload_band(total)
        out.append({"baseline": b, "student_id": b["student_id"],
                    "display_name": _display_name_for(students_by_id, b["student_id"]),
                    "weekly_total": total, "workload_band": band, "flagged": band != "on_track"})
    return out


@router.get("/classes/{classId}/commitments/weekly-updates", response_model=list[StudentWeeklyUpdate],
            tags=["commitments"], responses={401: {}, 403: {}})
def list_weekly_updates(classId: str, caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    snap = need_class(ctx, classId)
    students_by_id = {s.id: s for s in snap.students}
    rows = ctx.store.list_weekly_updates(classId)
    return [
        {"update": u, "student_id": u["student_id"],
         "display_name": _display_name_for(students_by_id, u["student_id"])}
        for u in reversed(rows)
    ]


@router.get("/classes/{classId}/commitments/change-log", response_model=list[ChangeLogEntry],
            tags=["commitments"], responses={401: {}, 403: {}, 404: {}})
def get_change_log(classId: str, studentId: str | None = Query(default=None, alias="studentId"),
                   caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    need_class(ctx, classId)
    return ctx.store.list_change_log(classId, studentId)


@router.post("/classes/{classId}/commitments/baselines/{baselineId}/decide", response_model=Baseline,
             tags=["commitments"], responses={401: {}, 403: {}, 404: {}, 409: {}, 422: {}})
def decide_baseline(classId: str, baselineId: str, body: BaselineDecisionRequest,
                    caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    snap = need_class(ctx, classId)
    effective = body.effectiveFromWeek
    if body.decision == "approved":
        if effective is None:
            effective = calendar_week_number(snap.weeks, ctx.clock())
        max_week = snap.weeks[-1].week_number if snap.weeks else None
        if effective is None or effective < 1 or (max_week is not None and effective > max_week):
            raise HTTPException(status_code=422, detail=f"Choose a week from 1 to {max_week}." if max_week else "Choose a valid week number.")
    try:
        result = ctx.store.decide_baseline(class_id=classId, baseline_id=baselineId, status=body.decision,
                                           effective_from_week=effective, decided_by=instructor_id_of(caller),
                                           decided_at=ctx.now_iso(), message=body.message)
    except KeyError:
        raise HTTPException(status_code=404, detail="No such pending baseline.")
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    ctx.service.invalidate(classId)
    return result


@router.post("/classes/{classId}/commitments/weekly-updates/{updateId}/reverse", response_model=WeeklyUpdate,
             tags=["commitments"], responses={401: {}, 403: {}, 404: {}, 409: {}})
def reverse_weekly_update(classId: str, updateId: str,
                          caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    need_class(ctx, classId)
    try:
        result = ctx.store.reverse_weekly_update(class_id=classId, update_id=updateId,
                                                  reversed_by=instructor_id_of(caller),
                                                  reversed_at=ctx.now_iso())
    except KeyError:
        raise HTTPException(status_code=404, detail="No such weekly update.")
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    ctx.service.invalidate(classId)
    return result


@router.get("/classes/{classId}/distribution/time", response_model=TimeDistribution, tags=["commitments"],
            responses={401: {}, 403: {}, 404: {}, 422: {}})
def time_distribution(classId: str, week: int | None = Query(default=None),
                      caller: Caller = Depends(get_caller), ctx=Depends(get_ctx)):
    """Counts per range only: no names, ids, exact hours, activity types or class names."""
    snap = need_class(ctx, classId)
    if caller.role == "student" and not any(s.id == caller.studentId for s in snap.students):
        raise HTTPException(status_code=403, detail="You are not in this class.")
    numbers = {w.week_number for w in snap.weeks}
    if week is None:
        week = calendar_week_number(snap.weeks, ctx.clock())
    if week not in numbers:
        raise HTTPException(status_code=422, detail="Choose a week in this term.")
    per_student: list[dict | None] = []
    mine: dict | None = None
    for s in snap.students:
        baselines = [b for b in snap.baselines if b["student_id"] == s.id]
        updates = [u for u in snap.weekly_updates if u["student_id"] == s.id]
        resolved = resolve_week(baselines, updates, week)
        hours = resolved["hours"] if reported(resolved["source"]) else None
        per_student.append(hours)
        if caller.role == "student" and s.id == caller.studentId:
            mine = hours
    return {"week": week, **distribution(per_student, mine)}
