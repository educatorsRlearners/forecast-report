import time
from collections.abc import Callable
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.deps import AppContext, set_ctx
from app.errors import install_handlers
from app.routers import classes, commitments, data, notes, resources, scores, support
from app.service import LeagueService
from app.store import SqlAlchemyStore

# The built React app (`npm run build` in frontend/). In the Docker image it is
# copied to /app/frontend/dist.
FRONTEND_DIR = Path(__file__).resolve().parents[2] / "frontend" / "dist"

DESCRIPTION = """\
Backend contract for the League Table web app (the React client in `frontend/`
generates its types from this document). Every client route lives under
`/app/`, so none collides with a path below.
"""


# index.html names the hashed build files, so the browser must check it on every load.
# "no-cache" still lets it reuse the file when the server says nothing changed (304).
NO_CACHE = "no-cache"
# Build files under /assets/ carry a content hash in the name: a new build has new names.
IMMUTABLE = "public, max-age=31536000, immutable"


class _CachedStaticFiles(StaticFiles):
    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            response.headers["Cache-Control"] = IMMUTABLE if path.startswith("assets/") else NO_CACHE
        return response


def create_app(
    db=None,
    store=None,
    clock: Callable[[], float] = time.time,
    frontend_dir: Path | None = FRONTEND_DIR,
    database_url: str | None = None,
    telemetry_exporters=None,
) -> FastAPI:
    if db is None or store is None:
        from app.toy_seed import build_toy

        toy = build_toy()
        db = db or toy.db
        if store is None:
            store = SqlAlchemyStore(database_url=database_url, class_ids=[c.id for c in toy.db.classes], seed=toy.seed)
    app = FastAPI(
        title="League Table Backend",
        version="1.0.0",
        description=DESCRIPTION,
        servers=[{"url": "http://localhost:8000"}],
    )
    ctx = AppContext(db=db, store=store, service=LeagueService(db, store, clock), clock=clock)
    set_ctx(ctx)
    app.state.ctx = ctx
    install_handlers(app)

    for module in (classes, commitments, notes, resources, scores, support, data):
        app.include_router(module.router)

    # Align the served OpenAPI with openapi.yaml: global Bearer auth.
    def _openapi():
        if app.openapi_schema:
            return app.openapi_schema
        from fastapi.openapi.utils import get_openapi

        schema = get_openapi(title=app.title, version=app.version,
                             description=app.description, routes=app.routes, servers=[{"url": "http://localhost:8000"}])
        schema["security"] = [{"bearerAuth": []}]
        schema["components"].setdefault("securitySchemes", {})["bearerAuth"] = {
            "type": "http", "scheme": "bearer", "bearerFormat": "JWT",
            "description": "JWT identifying the caller. Server derives role, studentId and class membership.",
        }
        # Public: the login picker has to work before anyone has a token.
        login_options = schema.get("paths", {}).get("/login/options", {}).get("get")
        if login_options is not None:
            login_options["security"] = []
        app.openapi_schema = schema
        return schema

    app.openapi = _openapi  # type: ignore[method-assign]

    from app.telemetry import setup_telemetry

    app.state.telemetry = setup_telemetry(app, getattr(store, "_engine", None), exporters=telemetry_exporters)

    if frontend_dir is not None and Path(frontend_dir).exists():
        index_html = Path(frontend_dir) / "index.html"

        # The single-page app: "/" and every client route under /app/ get
        # index.html so a deep link survives a reload.
        @app.get("/", include_in_schema=False)
        @app.get("/app", include_in_schema=False)
        @app.get("/app/{client_path:path}", include_in_schema=False)
        def spa(client_path: str = ""):
            return FileResponse(index_html, headers={"Cache-Control": NO_CACHE})

        # Built files (/assets/..., favicon). A missing file is a 404, never index.html.
        app.mount("/", _CachedStaticFiles(directory=frontend_dir), name="frontend")
    return app
