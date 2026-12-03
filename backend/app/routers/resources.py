"""Resources, referrals, My focus and the show_focus switch (spec 6.3, 9.4, 10, 13). Tags: resources, referrals, focus."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query

from app import resources, support
from app.auth import Caller, get_caller, instructor_id_of, require_instructor
from app.commitments import baseline_hours, resolve_week
from app.deps import get_ctx, need_class, own_class, student_class_ids
from app.models import (
    ClassSettings,
    ClassSettingsPatch,
    MyFocus,
    MyResources,
    Referral,
    ResourceView,
    ReferralRequest,
)
from app.service import active_baseline, class_support, evaluation_week_number

router = APIRouter()

WeekQuery = Query(default=None, ge=1, le=16, description="Week 1-16. Defaults to the latest complete week.")
OFF_TEXT = "Your instructor will share this after you've had a chance to talk."
PERCENT_CUTS = {"work_submitted": 80, "attendance": 70, "participation": 50}


def _require_student(caller: Caller) -> None:
    if caller.role != "student":
        raise HTTPException(status_code=403, detail="Students only.")


def _own_student_class(ctx, caller: Caller) -> str:
    ids = student_class_ids(ctx, caller.studentId or "")
    if not ids:
        raise HTTPException(status_code=403, detail="You are not in a class.")
    return caller.classId if caller.classId in ids else ids[0]


def _visible(ctx, class_id: str) -> list[dict]:
    return [r for r in ctx.store.list_resources(class_id) if resources.is_visible(r)]


def _commitment_flags(snap, student_id: str, week: int) -> dict[str, bool]:
    """Commitment triggers: hours above 0 in the approved baseline or the week's values. No approved
    baseline fires none."""
    base = active_baseline(snap.baselines, student_id)
    if base is None:
        return {}
    mine = [b for b in snap.baselines if b["student_id"] == student_id]
    week_hours = resolve_week(mine, [u for u in snap.weekly_updates if u["student_id"] == student_id],
                              week)["hours"]
    sets = [baseline_hours(base), week_hours]

    def any_over(fn) -> bool:
        return any(fn(h) > 0 for h in sets)

    return {"child_care": any_over(lambda h: h["childcare"]), "elder_care": any_over(lambda h: h["eldercare"]),
            "work_hours": any_over(lambda h: h["work"]),
            "university_team": any_over(lambda h: sum(a["hours"] for a in h["activities"]
                                                      if a["type"] == "university_team"))}


def _student_row(ctx, snap, class_id: str, student_id: str, week: int) -> dict | None:
    class_time = ctx.store.get_commitment_settings(class_id)["class_time"]
    return next((r for r in class_support(snap, class_time, week) if r["student"].id == student_id), None)


@router.get("/me/resources", response_model=MyResources, tags=["resources"], responses={401: {}, 403: {}})
def get_my_resources(caller: Caller = Depends(get_caller), ctx=Depends(get_ctx)):
    _require_student(caller)
    class_id = _own_student_class(ctx, caller)
    snap = need_class(ctx, class_id)
    sid = caller.studentId or ""
    visible = _visible(ctx, class_id)
    by_id = {r["id"]: r for r in visible}
    referred: list[dict] = []
    seen: set[str] = set()
    for ref in ctx.store.list_referrals(class_id, sid):  # newest first, so the latest message wins
        r = by_id.get(ref["resource_id"])
        if r is not None and r["id"] not in seen:
            seen.add(r["id"])
            referred.append({**resources.student_view(r), "message": ref["message"], "referredAt": ref["created_at"]})
    week = evaluation_week_number(snap)
    row = _student_row(ctx, snap, class_id, sid, week)
    bands = {f.key: f.band for f in row["support"].factors} if row else {}
    fired = resources.fired_triggers(bands, _commitment_flags(snap, sid, week))
    return {"directory": [resources.student_view(r) for r in visible],
            "suggestedForYou": resources.suggestions(fired, visible, seen),
            "suggestedByInstructor": referred}


@router.post("/classes/{classId}/students/{studentId}/referrals", response_model=list[Referral], status_code=201,
             tags=["referrals"], responses={401: {}, 403: {}, 404: {}, 422: {}})
def add_referrals(classId: str, studentId: str, body: ReferralRequest,
                  caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    snap = own_class(ctx, caller, classId)
    if not any(s.id == studentId and s.active for s in snap.students):
        raise HTTPException(status_code=422, detail="That student is not in this class.")
    if not body.resource_ids:
        raise HTTPException(status_code=422, detail="Choose at least one resource.")
    message = (body.message or "").strip() or None
    if message is not None and len(message) > resources.MAX_MESSAGE:
        raise HTTPException(status_code=422,
                            detail=f"The message can be at most {resources.MAX_MESSAGE} characters.")
    visible = {r["id"]: r for r in _visible(ctx, classId)}
    if any(rid not in visible for rid in body.resource_ids):
        raise HTTPException(status_code=422, detail="Choose resources from this class's list.")
    rows = ctx.store.add_referrals(class_id=classId, student_id=studentId, instructor_id=instructor_id_of(caller),
                                   resource_ids=list(dict.fromkeys(body.resource_ids)), message=message,
                                   at=ctx.now_iso())
    return [resources.referral_view(r, visible) for r in rows]


def referrals_of(ctx, class_id: str, student_id: str) -> list[dict]:
    """One student's referrals, newest first, each with its resource."""
    everything = {r["id"]: r for r in ctx.store.list_resources(class_id)}
    return [resources.referral_view(r, everything) for r in ctx.store.list_referrals(class_id, student_id)
            if r["resource_id"] in everything]


@router.get("/classes/{classId}/students/{studentId}/referrals", response_model=list[Referral],
            tags=["referrals"], responses={401: {}, 403: {}, 404: {}})
def list_referrals(classId: str, studentId: str, caller: Caller = Depends(require_instructor),
                   ctx=Depends(get_ctx)):
    own_class(ctx, caller, classId)
    return referrals_of(ctx, classId, studentId)


@router.get("/classes/{classId}/resources", response_model=list[ResourceView], tags=["resources"],
            responses={401: {}, 403: {}, 404: {}})
def list_class_resources(classId: str, caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    """The resources an instructor can refer a student to: this class's visible catalogue."""
    own_class(ctx, caller, classId)
    return [resources.student_view(r) for r in _visible(ctx, classId)]


@router.get("/classes/{classId}/settings", response_model=ClassSettings, tags=["settings"],
            responses={401: {}, 403: {}, 404: {}})
def get_class_settings(classId: str, caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    own_class(ctx, caller, classId)
    return {"show_focus": ctx.store.get_show_focus(classId)}


@router.patch("/classes/{classId}/settings", response_model=ClassSettings, tags=["settings"],
              responses={401: {}, 403: {}, 404: {}, 422: {}})
def patch_class_settings(classId: str, body: ClassSettingsPatch, caller: Caller = Depends(require_instructor),
                         ctx=Depends(get_ctx)):
    own_class(ctx, caller, classId)
    value = ctx.store.set_show_focus(classId, body.show_focus, actor_id=instructor_id_of(caller), at=ctx.now_iso())
    return {"show_focus": value}


def _goal_met_text(factor: support.Factor) -> str:
    key = factor.key
    if key in PERCENT_CUTS:
        return f"Goal met: {factor.label.lower()} is back above {PERCENT_CUTS[key]}%."
    return {"steady_progress": "Goal met: your weekly score is no longer falling.",
            "records_complete": "Goal met: this week's work is recorded.",
            "manageable_workload": "Goal met: your week is back under 60 hours.",
            "on_track_to_pass": "Goal met: your term score is back at or above the pass mark."}[key]


def _focus_state(ctx, caller: Caller, week: int | None):
    class_id = _own_student_class(ctx, caller)
    snap = need_class(ctx, class_id)
    week = week if week is not None else evaluation_week_number(snap)
    return class_id, snap, week


@router.get("/me/focus", response_model=MyFocus, response_model_exclude_none=True, tags=["focus"],
            responses={401: {}, 403: {}, 422: {}})
def get_my_focus(week: int | None = WeekQuery, caller: Caller = Depends(get_caller), ctx=Depends(get_ctx)):
    _require_student(caller)
    class_id, snap, week = _focus_state(ctx, caller, week)
    if not ctx.store.get_show_focus(class_id):
        return {"enabled": False}
    sid = caller.studentId or ""
    now = _student_row(ctx, snap, class_id, sid, week)
    if now is None:
        return {"enabled": True, "strengths": []}
    result = now["support"]
    out: dict = {"enabled": True, "strengths": [f.label for f in result.factors if f.band == support.ON_TRACK]}
    if result.focus_area is not None:
        out["focus"] = {"label": result.focus_area.label, "goal": result.focus_area.goal}
    before = _student_row(ctx, snap, class_id, sid, week - 1) if week > 1 else None
    prior = before["support"].focus_area if before else None
    if prior is not None:
        factor = next(f for f in result.factors if f.key == prior.key)
        if factor.band != support.NEEDS_SUPPORT and factor.band != support.NOT_REPORTED \
                and not ctx.store.has_focus_ack(class_id, sid, prior.key, week):
            out["goalMetAcknowledgement"] = {"factor": prior.key, "text": _goal_met_text(factor)}
    return out


@router.post("/me/focus/acknowledge", status_code=204, tags=["focus"], responses={401: {}, 403: {}, 422: {}})
def acknowledge_goal_met(factor: str = Query(..., description="The factor key from goalMetAcknowledgement."),
                         week: int | None = WeekQuery, caller: Caller = Depends(get_caller), ctx=Depends(get_ctx)):
    """Record that the student has seen the goal-met message, so it is not shown again."""
    _require_student(caller)
    class_id, _, week = _focus_state(ctx, caller, week)
    if factor not in support.FACTOR_ORDER:
        raise HTTPException(status_code=422, detail="Unknown factor.")
    ctx.store.add_focus_ack(class_id, caller.studentId or "", factor, week)
