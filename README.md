<div align="center">

# Forecast Report

> A private progress and support tool for a university class. Formerly League Table (tag `v1-league-table`).

[![CI](https://github.com/educatorsRlearners/forecast-report/actions/workflows/ci.yml/badge.svg)](https://github.com/educatorsRlearners/forecast-report/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/educatorsRlearners/forecast-report)](LICENSE)
[![Python 3.13](https://img.shields.io/badge/python-3.13-3776AB?logo=python&logoColor=white)](https://www.python.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![uv](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/astral-sh/uv/main/assets/badge/v0.json)](https://github.com/astral-sh/uv)
[![Docker Compose](https://img.shields.io/badge/docker-compose-2496ED?logo=docker&logoColor=white)](#installation)
[![Live demo](https://img.shields.io/badge/demo-live-brightgreen)](https://forecast-report-prod.onrender.com)

</div>

Forecast Report shows each student their own term-to-date progress, and no one else's. My progress gives the student's score range, the points to the next score range, the movement since last week, a forecast of where they may finish, and an anonymous count of the class in each score range. Students report their work, care, activities, and study hours for approval, compare their week with the class, browse resources, and read My focus once the instructor shares it.

Instructors approve commitments, see every student in a class view, and read a weekly digest of who could use a check-in. Each student has an individual support report, where the instructor keeps private notes with agreed goals and refers the student to resources. No screen ranks students, and the backend enforces scoring, support levels, and roles.

<div align="center">
<img src="_docs/images/my-progress.png" alt="The My progress screen for the demo student Amara Okonkwo in week 16, showing her score range, her final score range, and an anonymous count of the class in each score range" width="900">
</div>

## Installation

Choose Docker or a local install.

### Docker
Install Docker, then start the database and the app from the repository root:

```sh
docker compose up --build
```

The app runs at <http://localhost:8000> on Postgres, and the `db-data` volume keeps its data. Stop it with: 

```sh
docker compose down
```

### Local   
Install [uv](https://docs.astral.sh/uv/), Node 22, and `make`, then run two commands:

```sh
make install
make run
```

`make run` builds the React app into `frontend/dist/` (`make build-frontend`) and serves it with the API at <http://localhost:8000> on in-memory SQLite, so each run starts empty and reseeds. FastAPI serves the built files, so the browser talks to one origin.

To work on the frontend with hot reload, run the backend (`make run`) and, in a second terminal:

```sh
cd frontend
npm ci
npm run dev
```

The Vite dev server at <http://localhost:5173> proxies the API paths to `localhost:8000`. After you change `openapi.yaml`, run `npm run gen:api` in `frontend/` to regenerate the typed client in `frontend/src/api/schema.d.ts`; `make check` fails if that file is stale.

## Usage example

Open <http://localhost:8000>. The API docs are at <http://localhost:8000/docs>. The app seeds two demo classes of 24 students each (PHYS 204 and DATA 118).

Sign in with an access code. The sign-in screen lists the demo codes: `i1` (the instructor), `s01` (a student in class `c1`), and `t01` (a student in class `c2`). The same value works as a Bearer token for the API:

```sh
curl -H "Authorization: Bearer i1" "http://localhost:8000/me"
```

The demo tokens are public and unsigned; a production deployment needs signed identity tokens.

Live demos run on Render with Neon Postgres: [dev](https://forecast-report-dev.onrender.com) and [prod](https://forecast-report-prod.onrender.com). Log in as `demo-instructor`, `demo-amara` (class `c1`), or `demo-camila` (class `c2`). The free services sleep when idle so the first request can take up to a minute.

Reference docs:

- [Features](_docs/features.md)
- [API and auth](_docs/api.md)
- [Architecture](_docs/architecture.md)
- [Deployment](_docs/deployment.md)
- [Observability and the fault switch](_docs/observability.md)

## Development setup

```sh
make check      # lint, typecheck, backend and frontend tests, and compose port guard; CI runs the same checks as independent steps (needs Node 22)
make test-all   # every suite; needs Docker and Node
```

[Testing](_docs/testing.md) describes each suite. [Status](_docs/status.md) lists what is built and what remains. [Backend README](backend/README.md) covers `DATABASE_URL` and integration tests. [Product spec](_docs/spec.md) defines the scoring and support rules.

## Meta

Evan Simpson, [@educatorsRlearners](https://github.com/educatorsRlearners)

Distributed under the MIT license. See [LICENSE](LICENSE).

## Contributing

1. Fork the repository (<https://github.com/educatorsRlearners/forecast-report/fork>).
2. Create a branch (`git checkout -b feat/42-my-change`).
3. Commit your changes (`git commit -am 'Feature: Describe the change (#42)'`).
4. Push to the branch (`git push origin feat/42-my-change`).
5. Open a pull request.

Tasks are GitHub issues. [Process](_docs/process.md) describes the task lifecycle; [AGENTS.md](AGENTS.md) holds the working rules.
