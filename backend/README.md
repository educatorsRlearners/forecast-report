# Forecast Report backend

A FastAPI service implementing [`../openapi.yaml`](../openapi.yaml). Scores come from a seeded, in-memory toy data
source until a real adapter replaces it. Read-write state (class settings, commitments, the change log, notes,
resources, and referrals) lives in a SQLAlchemy-backed `AppStore`. Set `DATABASE_URL` to point it at a real
database; by default it uses in-memory SQLite, so every run starts with a fresh, empty store.

From the repo root, `make install`, `make run`, and `make test` do the following (`make help` lists them):

```sh
uv sync
uv run uvicorn app.main:create_app --factory --reload   # http://localhost:8000/docs
uv run pytest

# Keep data in a SQLite file instead of the default in-memory database:
DATABASE_URL="sqlite:///./league_table.db" uv run uvicorn app.main:create_app --factory --reload

# Point at Postgres instead (the driver is `psycopg`, chosen automatically):
DATABASE_URL="postgresql://user:pass@localhost:5432/league_table" uv run uvicorn app.main:create_app --factory --reload
```

`docker compose up` (from the repo root) starts a Postgres container and the backend wired to it through
`DATABASE_URL`, if you would rather not run Postgres yourself.

`make test-integration` runs `tests/test_integration_docker.py`. It boots the same compose stack, in its own
compose project with remapped ports so it does not collide with a stack you already run, and drives it
over real HTTP and Postgres. It checks what the fast in-memory suite cannot: the `DATABASE_URL` wiring, JSON
columns round-tripping through Postgres, and data surviving a backend restart and a full stack recreation. It
needs Docker and is slow, so the default `make test` run leaves it out.

`tests/compose_names.py` picks the project and the host ports. The main checkout and CI use `league_table_it`,
backend port 18000, and Postgres port 15433. A linked git worktree gets its own project and ports, derived from
its path, so worktrees can run the suite at once. Set `IT_PROJECT`, `IT_PORT`, and `IT_DB_PORT` to choose them
yourself, for example `IT_PORT=19950 IT_DB_PORT=16950 make test-integration`. See
[Testing](../_docs/testing.md) for the ranges and the ports it refuses.

Every endpoint takes a Bearer token (`bearerAuth`) except `GET /login/options`, which is public. The demo accepts
opaque tokens: `i1` (instructor `i1`), `s01` (student `s01` in `c1`), `t03` (student `t03` in `c2`), and the
`student:<sid>:<cid>` and `instructor:<iid>` forms. A student reads only their own progress, commitments,
resources, and focus; class data reaches them only as anonymous counts. Notes never reach a student.

The server also serves the built React app from `../frontend/dist`, so open <http://localhost:8000> for the app.

## Layout

| Path | Role |
| --- | --- |
| `app/main.py` | `create_app(db, store, clock, ...)`, so tests and later adapters can inject their own; serves the built frontend |
| `app/datasource.py` | The read-only `DataSource` interface an adapter implements |
| `app/store.py` | The read-write `AppStore` interface and `SqlAlchemyStore`: class settings, baselines, weekly updates, the change log, notes, resources, referrals, and the show-focus switch |
| `app/db.py`, `app/db_models.py` | SQLAlchemy engine and session setup (`DATABASE_URL`-configured, database-agnostic) and the ORM tables `SqlAlchemyStore` uses |
| `app/auth.py` | Bearer token parsing into a `Caller`, with the demo tokens, and the instructor guard |
| `app/deps.py` | The shared app context and class-access helpers the routers use |
| `app/models.py` | Response schemas; field names match `openapi.yaml` |
| `app/errors.py` | Error types and the handlers that turn them into JSON responses |
| `app/mock_db.py`, `app/toy_seed.py` | The toy `DataSource` and the seeded demo classes (2 × 24 students, 16 weeks) with commitments and notes |
| `app/scoring.py` | Pure scoring: weighted raw score, hours resolution, weight normalisation, score ranges, term-to-date score, gap, movement, and breakdown |
| `app/forecast.py` | Pure end-of-term score range forecast from a simple projection |
| `app/commitments.py` | Pure commitment rules: hours by week, limits and validation, study minimums, weekly total and workload band, and time distributions |
| `app/support.py` | Pure support engine: seven factors, levels, focus area, goal, and digest status |
| `app/resources.py` | The starter resource catalogue and the fixed trigger mapping |
| `app/service.py` | The 60 s snapshot cache, stale-snapshot fallback, data check, refresh cooldown, and shared progress, distribution, and class support helpers |
| `app/faults.py` | The demo-only fault switch (see [Observability](../_docs/observability.md)) |
| `app/telemetry.py` | OpenTelemetry traces, metrics, and trace-correlated JSON logs, off unless `OTEL_EXPORTER_OTLP_ENDPOINT` is set |
| `app/routers/` | `classes.py` (login options, `/me`, classes, bootstrap, weights and score ranges), `commitments.py` (baselines, weekly updates, approval, commitment settings, time distributions), `scores.py` (progress and score range distribution), `support.py` (class view, digest, and support report), `notes.py`, `resources.py` (resources, referrals, My focus, and the show-focus switch), and `data.py` (status and refresh) |

To point the store at Postgres or another SQLAlchemy-supported database, change `DATABASE_URL`;
`SqlAlchemyStore` does not assume SQLite. To swap in a real scores source, write a class with the `DataSource`
methods and pass it to `create_app`.
