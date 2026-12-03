"""Outreach notes with an optional agreed goal. Tag: notes. Instructor only for the MVP; never sent to students."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from app.auth import Caller, instructor_id_of, require_instructor
from app.deps import get_ctx, own_class
from app.models import Note, NotePatch, NoteRequest
from app.service import evaluation_week_number

router = APIRouter()
ROLE = "instructor"  # the only author role until advisors (#132)

NOTE_ERRORS: dict[int | str, dict[str, Any]] = {401: {}, 403: {}, 404: {}, 422: {}}


def author_name(author_id: str) -> str:
    return "Demo instructor" if author_id == "i1" else "Instructor"


def note_view(note: dict) -> dict:
    return {"id": note["id"], "authorId": note["instructor_id"], "authorName": author_name(note["instructor_id"]),
            "authorRole": note["author_role"], "body": note["body"], "goalAgreed": note["goal_agreed"],
            "goalMetAt": note["goal_met_at"], "createdAt": note["created_at"]}


def _student_in_class(snap, student_id: str) -> None:
    if not any(s.id == student_id and s.active for s in snap.students):
        raise HTTPException(status_code=404, detail="That student is not in this class.")


@router.post("/classes/{classId}/students/{studentId}/notes", response_model=Note, status_code=201,
             tags=["notes"], responses=NOTE_ERRORS)
def add_note(classId: str, studentId: str, body: NoteRequest,
             caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    snap = own_class(ctx, caller, classId)
    _student_in_class(snap, studentId)
    note = ctx.store.add_note(class_id=classId, student_id=studentId, author_id=instructor_id_of(caller),
                              author_role=ROLE, body=body.body, goal_agreed=body.goalAgreed or None,
                              week_id=f"w{evaluation_week_number(snap)}", at=ctx.now_iso())
    return note_view(note)


@router.patch("/classes/{classId}/students/{studentId}/notes/{noteId}", response_model=Note, tags=["notes"],
              responses={**NOTE_ERRORS, 409: {}})
def mark_goal_met(classId: str, studentId: str, noteId: str, body: NotePatch,
                  caller: Caller = Depends(require_instructor), ctx=Depends(get_ctx)):
    snap = own_class(ctx, caller, classId)
    note = ctx.store.get_note(classId, studentId, noteId)
    if note is None:
        raise HTTPException(status_code=404, detail="No such note.")
    if note["instructor_id"] != instructor_id_of(caller):
        raise HTTPException(status_code=403, detail="Only the author of a note can mark its goal met.")
    try:
        saved = ctx.store.mark_goal_met(class_id=classId, student_id=studentId, note_id=noteId,
                                        actor_id=instructor_id_of(caller), actor_role=ROLE,
                                        week_id=f"w{evaluation_week_number(snap)}", at=ctx.now_iso())
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return note_view(saved)
