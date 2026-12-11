"""GET /classes, bootstrap, settings. Tags: classes, settings."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query

from app.auth import Caller, get_caller, instructor_id_of, require_instructor
from app.deps import get_ctx, need_class, student_class_ids
from app.models import (
    Bootstrap,
    Class,
    LeagueSettings,
    LeagueSettingsPatch,
    LoginOptions,
    Me,
)
from app.scoring import (
    DEFAULT_SCORE_RANGES,
    InvalidScoreRanges,
    normalise_weights,
    validate_score_ranges,
)
from app.service import latest_complete_week_id

router = APIRouter(tags=["classes"])


@router.get("/login/options", response_model=LoginOptions, tags=["login"])
def get_login_options(ctx=Depends(get_ctx)):
    """Public: no Bearer token. Just class/student names for the login
    picker — no scores, hours or other personal data."""
    classes = []
    for c in ctx.db.list_classes():
        students = [s for s in ctx.db.list_students(c.id) if s.active]
        classes.append({
            "id": c.id, "name": c.name, "instructor_id": c.instructor_id,
            "students": [{"id": s.id, "display_name": s.display_name} for s in students],
        })
    return {"classes": classes}


@router.get("/me", response_model=Me, response_model_exclude_none=True, tags=["login"],
            responses={401: {"description": "Missing/invalid Bearer token"}})
def get_me(caller: Caller = Depends(get_caller), ctx=Depends(get_ctx)):
    """Who the token belongs to, so the browser never parses the token itself."""
    if caller.role == "student":
        sid = caller.studentId or ""
        class_ids = student_class_ids(ctx, sid)
        if not class_ids:
            raise HTTPException(status_code=401, detail="Unknown student.")
        student = next((s for c in class_ids for s in ctx.db.list_students(c) if s.id == sid), None)
        return {"role": "student", "displayName": student.display_name if student else sid,
                "studentId": sid, "classIds": class_ids}
    iid = instructor_id_of(caller)
    return {"role": caller.role, "displayName": "Demo instructor" if iid == "i1" else "Instructor",
            "classIds": [c.id for c in ctx.db.list_classes(iid)]}


@router.get("/classes", response_model=list[Class], tags=["classes"],
            responses={401: {"description": "Missing/invalid Bearer token"},
                       403: {"description": "Forbidden"}})
def list_classes(instructor_id: str | None = Query(default=None, alias="instructor_id"),
                 caller: Caller = Depends(get_caller), ctx=Depends(get_ctx)):
    iid = instructor_id or instructor_id_of(caller)
    if caller.role == "instructor" and iid != instructor_id_of(caller):
        raise HTTPException(status_code=403, detail="Passing another instructor's id is forbidden.")
    if caller.role == "student":
        raise HTTPException(status_code=403, detail="Instructor only.")
    return [c.model_dump(exclude_none=True) for c in ctx.db.list_classes(iid)]


@router.get("/classes/{classId}/bootstrap", response_model=Bootstrap, tags=["classes"],
            responses={401: {}, 403: {}, 404: {}})
def get_bootstrap(classId: str, caller: Caller = Depends(get_caller), ctx=Depends(get_ctx)):
    snap = need_class(ctx, classId)
    if caller.role == "student" and classId not in student_class_ids(ctx, caller.studentId or "") \
            and caller.classId != classId:
        raise HTTPException(status_code=403, detail="That class is not yours to read.")
    klass = next((c for c in ctx.db.list_classes() if c.id == classId), None)
    classes = ctx.db.list_classes(klass.instructor_id if klass else None)
    settings = snap.settings
    defaults = {c.key: c.default_weight for c in snap.criteria}
    weights = settings.get("weights") or defaults
    try:
        accounts = ctx.db.list_accounts()
    except AttributeError:
        accounts = []
    weeks_with_data = sorted({e.week_id for e in snap.entries})
    return {
        "klass": klass.model_dump(exclude_none=True) if klass else {"id": classId},
        "classes": [c.model_dump(exclude_none=True) for c in classes],
        "weeks": [w.model_dump() for w in snap.weeks],
        "criteria": [c.model_dump() for c in snap.criteria],
        "weights": weights,
        "defaultWeights": defaults,
        "accounts": accounts,
        "weeksWithData": weeks_with_data,
        "latestCompleteWeekId": latest_complete_week_id(snap),
        "source": ctx.source_info(),
        "lastUpdated": int(snap.at * 1000),
        "issues": [i.model_dump() for i in snap.issues],
    }


@router.put("/classes/{classId}/settings", response_model=LeagueSettings, tags=["settings"],
            responses={401: {}, 403: {}, 422: {}})
def save_settings(classId: str, patch: LeagueSettingsPatch,
                  caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    need_class(ctx, classId)
    data = patch.model_dump(exclude_none=True)
    if data.get("weights") is not None:
        data["weights"] = normalise_weights(data["weights"])
    if data.get("scoreRanges") is not None:
        try:
            data["score_ranges"] = validate_score_ranges(data.pop("scoreRanges"))
        except InvalidScoreRanges as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
    saved = ctx.store.save_league_settings(classId, data)
    # bust cache so bootstrap and scores use new settings
    ctx.service.invalidate(classId)
    return {"weights": saved.get("weights"), "scoreRanges": saved.get("score_ranges") or DEFAULT_SCORE_RANGES}
