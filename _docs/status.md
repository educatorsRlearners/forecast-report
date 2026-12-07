# Status

Where the project stands.

Forecast Report is being refactored from League Table (tag `v1-league-table`). The checklist below describes the code still in place; #126 replaced the old page with a React and TypeScript shell (sign-in, role routes, design system, generated API client); the real screens arrive in phases #127 to #133. The refactor is tracked in the phase issues #124 to #134.

- [x] FastAPI backend implementing the whole OpenAPI contract, on toy scores and a SQLAlchemy-backed store (SQLite by default, `DATABASE_URL`-configured)
- [x] React, TypeScript, and Vite frontend shell served by FastAPI: access-code sign-in with demo codes, role routes under `/app/`, the Classical design system, a generated API client, and axe checks (#126). No real screens yet
- [x] Phase 2 (#127): term-to-date bands, gap, movement and breakdown from the backend, validated per-class band boundaries, the My progress screen with the anonymous class distribution, and (until it was removed) Present mode for the instructor
- [x] Raw score per student and week, with criterion weights normalised to 100 (the table, podium, and commitment factor were removed in #125)
- [x] Instructor notes (the risk digest, risk records, risk settings, and student standing were removed in the MVP Slice A, #181)
- [x] MVP Slice B (#180): individual support report (`/app/instructor/students/:studentId/support`) and notes with an agreed goal that its author can mark met; referrals and the show-focus toggle are left as marked places for Slice C (#179)
- [x] MVP Slice A (#181): the pure support module (`backend/app/support.py`: seven factors, levels, focus area and goal), the class view with sorting and filters, and the digest
- [x] Roles and privacy scoping enforced on the server
- [x] Student self-service for commitments (baseline submission, weekly updates) with instructor approval, effective-week choice, and reversal
- [x] Phase 4 commitments (#129): activities, other classes, study minimums, approval messages, weekly total hours with workload band, time distributions, change log, class settings, and the screens for them
- [x] Postgres `AppStore` in production: the deployed dev and prod services run on Neon Postgres (see [Deployment](deployment.md))
- [x] Alert on failing commitment submissions, shown firing (see [`ops/alerts/`](../ops/alerts/README.md))
- [ ] Google Sheets adapter and a data check against a real sheet
- [ ] University sign-in (JWT issuance), privacy review, retention, and backups before real students use it

The phasing in [`spec.md`](spec.md) holds the plan.
