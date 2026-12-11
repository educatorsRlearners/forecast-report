"""Term-to-date progress and the anonymous score range distribution. Tags: scores."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query

from app.auth import Caller, get_caller
from app.deps import get_ctx, need_class, student_class_ids
from app.models import ScoreRangeDistribution, StudentProgress
from app.service import (
    evaluation_week_number,
    score_range_distribution,
    student_progress,
)

router = APIRouter(tags=["scores"])

WeekQuery = Query(default=None, ge=1, le=16, description="Week 1-16. Defaults to the latest complete week.")


def _student_in_class(ctx, caller: Caller, class_id: str) -> None:
    if caller.role == "student" and class_id not in student_class_ids(ctx, caller.studentId or ""):
        raise HTTPException(status_code=403, detail="That class is not yours to read.")


@router.get("/classes/{classId}/students/{studentId}/progress", response_model=StudentProgress,
            responses={401: {}, 403: {}, 404: {}, 422: {}})
def get_progress(classId: str, studentId: str, week: int | None = WeekQuery,
                 caller: Caller = Depends(get_caller), ctx=Depends(get_ctx)):
    snap = need_class(ctx, classId)
    if caller.role == "student":
        if caller.studentId != studentId:
            raise HTTPException(status_code=403, detail="You can only see your own progress.")
        _student_in_class(ctx, caller, classId)
    elif caller.role != "instructor":
        raise HTTPException(status_code=403, detail="Not available to this role.")
    student = next((s for s in snap.students if s.id == studentId), None)
    if student is None:
        raise HTTPException(status_code=404, detail="Unknown student.")
    return student_progress(snap, student, week if week is not None else evaluation_week_number(snap))


@router.get("/classes/{classId}/distribution/score-ranges", response_model=ScoreRangeDistribution,
            response_model_exclude_unset=True, responses={401: {}, 403: {}, 404: {}, 422: {}})
def get_score_range_distribution(classId: str, week: int | None = WeekQuery,
                                 caller: Caller = Depends(get_caller), ctx=Depends(get_ctx)):
    snap = need_class(ctx, classId)
    if caller.role == "student":
        _student_in_class(ctx, caller, classId)
    elif caller.role != "instructor":
        raise HTTPException(status_code=403, detail="Not available to this role.")
    return score_range_distribution(snap, week if week is not None else evaluation_week_number(snap),
                                    caller.studentId if caller.role == "student" else None)
