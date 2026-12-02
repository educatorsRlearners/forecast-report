"""Shared context + helpers for routers."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from fastapi import HTTPException

from app.datasource import Snapshot
from app.service import LeagueService

_ctx = None


@dataclass
class AppContext:
    db: Any
    store: Any
    service: LeagueService
    clock: Callable[[], float]

    def source_info(self) -> dict:
        return {"kind": self.db.kind, "label": self.db.label,
                "demo": self.db.kind == "toy", "store": self.store.label}

    def now_ms(self) -> int:
        return int(self.clock() * 1000)

    def now_iso(self) -> str:
        return datetime.fromtimestamp(self.clock(), tz=UTC).isoformat()


def get_ctx() -> AppContext:
    assert _ctx is not None, "app context not initialised"
    return _ctx


def set_ctx(ctx: AppContext) -> None:
    global _ctx
    _ctx = ctx


def need_class(ctx: AppContext, class_id: str) -> Snapshot:
    if not ctx.service.has_class(class_id):
        raise HTTPException(status_code=404, detail="Unknown class.")
    return ctx.service.snapshot(class_id)


def student_class_ids(ctx: AppContext, student_id: str) -> list[str]:
    out: list[str] = []
    try:
        classes = ctx.db.list_classes()
    except Exception:
        return out
    for c in classes:
        try:
            if any(s.id == student_id for s in ctx.db.list_students(c.id)):
                out.append(c.id)
        except Exception:
            continue
    return out
