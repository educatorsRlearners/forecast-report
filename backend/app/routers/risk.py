"""Risk, standing, notes. Tags: risk, students. Commitments live in routers/commitments.py."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query

from app.auth import Caller, get_caller, instructor_id_of, require_instructor
from app.deps import get_ctx, need_class
from app.models import (
    Digest,
    Note,
    NoteRequest,
    RiskRecord,
    RiskSettings,
    RiskSettingsPatch,
    Standing,
)
from app.risk import LEVELS as LEVEL_ORDER
from app.risk import diff_state, evaluate_signals
from app.service import (
    evaluation_week_number,
    hours_at,
    risk_weekly,
)

router = APIRouter()
HELP_TEXT = "Office hours are Tuesdays 2–4pm, and the advising team can be reached at advising@example.edu."  # noqa: RUF001


def _require_self_if_student(caller: Caller, student_id: str, detail: str) -> None:
    """Instructors may read any student; a student may read only themselves."""
    if caller.role == "student" and caller.studentId != student_id:
        raise HTTPException(status_code=403, detail=detail)


def _note_counts_by_student(notes: list[dict]) -> dict[str, int]:
    counts: dict[str, int] = {}
    for n in notes:
        counts[n["student_id"]] = counts.get(n["student_id"], 0) + 1
    return counts


def _digest_group(ctx, klass, instructor_id: str, week: int | None) -> dict:
    current = ctx.service.evaluate_class(klass.id, week)
    if current["week"] > 1:
        prior = ctx.service.evaluate_class(klass.id, current["week"] - 1)
    else:
        prior = {"week": None, "rows": []}
    prior_by_id = {r["student_id"]: r for r in prior["rows"]}
    note_counts = _note_counts_by_student(ctx.store.list_notes(klass.id, None, instructor_id))
    rows = []
    for r in current["rows"]:
        status = diff_state(prior_by_id.get(r["student_id"]), r)
        if status == "quiet":
            continue
        rows.append({"student_id": r["student_id"], "display_name": r["display_name"],
                     "level": r["level"], "status": status,
                     "priorLevel": (prior_by_id.get(r["student_id"]) or {}).get("level"),
                     "signals": [s["label"] for s in r["signals"] if s["on"]],
                     "notes": note_counts.get(r["student_id"], 0)})
    level_order = {lvl: i for i, lvl in enumerate(LEVEL_ORDER)}
    rows.sort(key=lambda r: (-level_order.get(r["level"], 0), r["display_name"].lower()))
    return {"classId": klass.id, "className": klass.name, "week": current["week"],
            "comparedWith": prior["week"], "rows": rows}


@router.get("/instructor/digest", response_model=Digest, tags=["risk"],
            responses={401: {}, 403: {}})
def get_digest(week: int | None = Query(default=None, alias="week",
                                        description="Week number. Defaults to each class's own latest complete week."),
               caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    instructor_id = instructor_id_of(caller)
    groups = [_digest_group(ctx, klass, instructor_id, week) for klass in ctx.db.list_classes(instructor_id)]
    return {"instructorId": instructor_id, "groups": groups, "computedAt": ctx.now_iso()}


def _risk_record(ctx, classId: str, studentId: str, caller: Caller) -> dict:
    snap = need_class(ctx, classId)
    student = next((s for s in snap.students if s.id == studentId), None)
    if student is None:
        raise HTTPException(status_code=404, detail="No such student in this class.")
    risk_settings = ctx.store.get_risk_settings(classId)

    def evaluate_at(week_number: int) -> dict:
        return evaluate_signals(weekly=risk_weekly(snap, student, week_number),
                                hours=hours_at(snap, student, week_number),
                                thresholds=risk_settings["thresholds"], active=risk_settings["active"])

    week = evaluation_week_number(snap)
    current = evaluate_at(week)
    joined = student.joined_week or 1
    history = [{"week_number": w, "level": ev["level"], "count": len(ev["signals_on"])}
               for w in range(max(joined, 2), week + 1) for ev in [evaluate_at(w)]]
    klass = next((c for c in ctx.db.list_classes() if c.id == classId), None)
    notes = ctx.store.list_notes(classId, studentId, instructor_id_of(caller)) if caller.role == "instructor" else []
    return {"classId": classId, "className": klass.name if klass else classId,
            "student_id": studentId, "display_name": student.display_name, "week": week,
            "level": current["level"], "oneAway": current["oneAway"], "signals": current["signals"],
            "metrics": current["metrics"], "thresholds": risk_settings["thresholds"],
            "history": history, "notes": notes}


@router.get("/classes/{classId}/students/{studentId}/risk", response_model=RiskRecord, tags=["risk"],
            responses={401: {}, 403: {}, 404: {}})
def get_risk_record(classId: str, studentId: str,
                    caller: Caller = Depends(get_caller), ctx=Depends(get_ctx)):
    _require_self_if_student(caller, studentId, "A student may only open their own standing.")
    return _risk_record(ctx, classId, studentId, caller)


@router.post("/classes/{classId}/students/{studentId}/notes", response_model=Note,
             status_code=201, tags=["risk"], responses={400: {}, 401: {}, 403: {}})
def add_note(classId: str, studentId: str, body: NoteRequest,
             caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    need_class(ctx, classId)
    text = (body.body or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="A note needs some text.")
    return ctx.store.add_note(class_id=classId, student_id=studentId,
                              instructor_id=instructor_id_of(caller), body=text,
                              at=ctx.now_iso())


@router.get("/classes/{classId}/risk-settings", response_model=RiskSettings, tags=["risk"],
            responses={401: {}, 403: {}})
def get_risk_settings(classId: str, caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    need_class(ctx, classId)
    return ctx.store.get_risk_settings(classId)


@router.put("/classes/{classId}/risk-settings", response_model=RiskSettings, tags=["risk"],
            responses={401: {}, 403: {}})
def save_risk_settings(classId: str, patch: RiskSettingsPatch,
                       caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    need_class(ctx, classId)
    return ctx.store.save_risk_settings(classId, patch.model_dump(exclude_none=True))


@router.get("/me/standing", response_model=Standing, tags=["students"],
            responses={401: {}, 403: {}})
def get_standing(classId: str = Query(alias="classId"), studentId: str = Query(alias="studentId"),
                 caller: Caller = Depends(get_caller), ctx=Depends(get_ctx)):
    _require_self_if_student(caller, studentId, "A student may only read their own standing.")
    record = _risk_record(ctx, classId, studentId,
                          Caller(role="student", studentId=studentId, classId=classId))
    return {"student_id": record["student_id"], "display_name": record["display_name"],
            "week": record["week"], "level": record["level"],
            "signals": [s for s in record["signals"] if s["on"]],
            "metrics": record["metrics"], "help": HELP_TEXT}
