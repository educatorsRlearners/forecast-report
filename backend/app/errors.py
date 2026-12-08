import os
import logging

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.datasource import SourceUnavailable

logger = logging.getLogger(__name__)


class RefreshTooSoon(Exception):
    def __init__(self, retry_after: int):
        self.retry_after = retry_after
        super().__init__(f"Please wait {retry_after}s before refreshing again.")


class ClassNotFound(Exception):
    """Raised when a class id is not present in the data source listing."""

    def __init__(self, class_id: str):
        self.class_id = class_id
        super().__init__(f"Unknown class '{class_id}'.")


_FIELD_LABELS = {
    "credits": "Credits", "class_time": "Class time", "study_ratio": "Study hours for each credit",
    "work": "Work", "childcare": "Child care", "eldercare": "Elder care",
    "study_this": "Study for this class", "study_other": "Study for other classes",
    "hours": "Hours", "name": "Name", "label": "Name", "type": "Type", "message": "Message",
    "body": "Note", "goalAgreed": "Goal agreed", "activities": "Activities", "other_classes": "Other classes", "activity_types": "Activity types",
}


def _num(value) -> str:
    return str(int(value)) if float(value) == int(value) else str(value)


def _readable(error: dict) -> dict:
    """One plain sentence for a Pydantic error, naming the limit, plus the field it belongs to."""
    loc = [p for p in error.get("loc", ()) if p not in ("body", "query", "path")]
    names = [p for p in loc if isinstance(p, str)]
    field = names[-1] if names else "value"
    label = _FIELD_LABELS.get(field, field.replace("_", " ").capitalize())
    index = next((p for p in reversed(loc) if isinstance(p, int)), None)
    if index is not None:
        label = f"{label} (item {index + 1})"
    ctx = error.get("ctx") or {}
    kind = error.get("type", "")
    if kind == "less_than_equal":
        text = f"{label} can be at most {_num(ctx['le'])}."
    elif kind == "less_than":
        text = f"{label} must be less than {_num(ctx['lt'])}."
    elif kind == "greater_than_equal":
        text = f"{label} must be at least {_num(ctx['ge'])}."
    elif kind == "greater_than":
        text = f"{label} must be more than {_num(ctx['gt'])}."
    elif kind in ("string_too_long", "too_long"):
        text = f"{label} can have at most {ctx.get('max_length')} {'characters' if kind == 'string_too_long' else 'items'}."
    elif kind == "string_too_short" and ctx.get("min_length") == 1:
        text = f"{label} cannot be empty."
    elif kind in ("string_too_short", "too_short"):
        text = f"{label} needs at least {ctx.get('min_length')} {'characters' if kind == 'string_too_short' else 'items'}."
    elif kind == "missing":
        text = f"{label} is required."
    elif kind.endswith("_parsing") or kind.endswith("_type"):
        text = f"{label} must be a number." if "float" in kind or "int" in kind else f"{label} is not valid."
    else:
        text = f"{label} is not valid."
    return {"field": field, "message": text}


def install_handlers(app: FastAPI) -> None:
    @app.exception_handler(SourceUnavailable)
    async def source_unavailable(request: Request, exc: SourceUnavailable):
        return JSONResponse(status_code=503, content={"message": "The data source did not respond."})

    @app.exception_handler(RefreshTooSoon)
    async def refresh_too_soon(request: Request, exc: RefreshTooSoon):
        return JSONResponse(
            status_code=429,
            content={"message": str(exc)},
            headers={"Retry-After": str(exc.retry_after)},
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError):
        errors = [_readable(e) for e in exc.errors()]
        return JSONResponse(status_code=422, content={
            "message": " ".join(e["message"] for e in errors) or "Some values are not valid.",
            "errors": errors,
        })

    # Normalise all HTTP errors to {"message": ...} per openapi.yaml Error schema.
    @app.exception_handler(HTTPException)
    async def http_normaliser(request: Request, exc: HTTPException):
        detail = exc.detail if isinstance(exc.detail, str) else str(exc.detail)
        return JSONResponse(status_code=exc.status_code, content={"message": detail},
                            headers=exc.headers or {})

    @app.exception_handler(ClassNotFound)
    async def class_not_found(request: Request, exc: ClassNotFound):
        return JSONResponse(status_code=404, content={"message": str(exc)})

    # Catch-all: every unexpected failure stays contract-consistent with the
    # documented Error schema instead of leaking FastAPI's default 500 body.
    @app.exception_handler(Exception)
    async def unhandled(request: Request, exc: Exception):
        logger.exception("Unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse(status_code=500, content={"message": "Something went wrong."})
