.PHONY: help install run build-frontend test test-frontend lint-frontend test-integration e2e check-ports lint check test-all

# uv uses backend/.venv. A VIRTUAL_ENV left over from another project only makes uv warn, so drop it.
unexport VIRTUAL_ENV

help: ## List the available commands
	@grep -E '^[[:alnum:]_%/-][[:alnum:]_%./-]*:.*##' $(MAKEFILE_LIST) | awk -F ':.*## ' '{n[NR]=$$1; d[NR]=$$2; if (length($$1) > w) w = length($$1)} END {if (w < 16) w = 16; for (i = 1; i <= NR; i++) printf "  make %-*s %s\n", w, n[i], d[i]}'

install: ## Install backend dependencies
	cd backend && uv sync

# npm ci runs again only when package.json or the lockfile changes.
frontend/node_modules/.package-lock.json: frontend/package.json frontend/package-lock.json
	cd frontend && npm ci

build-frontend: frontend/node_modules/.package-lock.json ## Build the React app into frontend/dist (requires Node 22)
	cd frontend && npm run build

run: build-frontend ## Build the frontend, then serve the app at http://localhost:8000 (API docs at /docs), auto-reloading
	cd backend && uv run uvicorn app.main:create_app --factory --reload

test: ## Run the backend tests
	cd backend && uv run pytest

test-frontend: ## Install the frontend (npm ci) and run its Vitest + Testing Library tests in jsdom (requires Node 22)
	cd frontend && npm ci && npm test

lint-frontend: frontend/node_modules/.package-lock.json ## Typecheck, ESLint (with jsx-a11y), design-token and generated-types checks for the frontend (requires Node 22)
	cd frontend && npm run typecheck && npm run lint && npm run check:tokens && npm run check:api

test-integration: ## Run the docker-compose/Postgres integration tests (requires Docker)
	cd backend && uv run pytest -m integration tests/test_integration_docker.py

e2e: ## Run the Playwright browser e2e tests against docker-compose (requires Docker + Node)
	# Drives your installed Brave browser (e2e/browser.js) instead of downloading
	# Playwright's own Chromium. No Brave found: `cd e2e && npx playwright install chromium`.
	cd e2e && npm ci && npm test

check-ports: ## Fail if a test compose override re-publishes the dev stack's host ports (needs only the docker CLI)
	python3 scripts/check-compose-ports.py

lint: ## Run ruff and mypy over the backend
	cd backend && uv run ruff check app tests && uv run mypy app

check: ## Run lint, frontend checks, the unit tests, the frontend tests and the port guard, and report every failure (needs Node 22, no Docker); CI runs the same checks as independent steps
	@failed=""; \
	for target in lint lint-frontend test test-frontend check-ports; do \
		$(MAKE) $$target || failed="$$failed $$target"; \
	done; \
	if [ -n "$$failed" ]; then echo "make check failed:$$failed"; exit 1; fi; \
	echo "make check passed"

test-all: ## Run every test suite: unit, frontend, port guard, integration, e2e (requires Docker + Node)
	$(MAKE) test
	$(MAKE) test-frontend
	$(MAKE) check-ports
	$(MAKE) test-integration
	$(MAKE) e2e
