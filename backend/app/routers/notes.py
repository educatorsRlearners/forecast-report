"""Outreach notes. Tag: notes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from app.auth import Caller, instructor_id_of, require_instructor
from app.deps import get_ctx, need_class
from app.models import Note, NoteRequest

router = APIRouter()


@router.post("/classes/{classId}/students/{studentId}/notes", response_model=Note,
             status_code=201, tags=["notes"], responses={400: {}, 401: {}, 403: {}})
def add_note(classId: str, studentId: str, body: NoteRequest,
             caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    need_class(ctx, classId)
    text = (body.body or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="A note needs some text.")
    return ctx.store.add_note(class_id=classId, student_id=studentId,
                              instructor_id=instructor_id_of(caller), body=text,
                              at=ctx.now_iso())
