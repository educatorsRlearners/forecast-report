# Status

Where the project stands.

Forecast Report replaced League Table (tag `v1-league-table`); the phase issues #124 to #134 track the refactor. The checked items are on `main`. The unchecked items are planned, each with its issue.

- [x] FastAPI backend implementing the whole OpenAPI contract, on toy scores and a SQLAlchemy-backed store (SQLite by default, `DATABASE_URL`-configured)
- [x] React, TypeScript, and Vite frontend served by FastAPI: access-code sign-in with demo codes, role routes under `/app/`, the Classical design system, a generated API client, and axe checks (#126), plus a light and dark theme
- [x] Raw score per student and week, with criterion weights normalised to 100 (the League Table ranking and adjustment were removed in #125)
- [x] Phase 2 (#127): term-to-date score ranges, gap, movement, and breakdown, validated per-class score range boundaries, and the My progress screen with the anonymous score range distribution
- [x] Phase 3, first part (#128): the end-of-term score range forecast from a simple projection, on My progress and in the class view
- [x] Phase 4 (#129): commitments with activities, other classes, study minimums, approval messages, weekly total hours with workload band, time distributions, change log, class settings, and the screens for them
- [x] MVP Slice A (#181): the support module (`backend/app/support.py`: seven factors, levels, focus area, and goal), the class view with sorting and filters, and the digest
- [x] MVP Slice B (#180): the individual support report and private notes with an agreed goal that its author can mark met
- [x] MVP Slice C (#179): the resource catalogue, referrals, Resources and My focus for students, the show-focus switch, and the MVP walkthrough test
- [x] Roles and privacy scoping enforced on the server; no screen ranks students
- [x] Postgres `AppStore` in production: the deployed dev and prod services run on Neon Postgres (see [Deployment](deployment.md))
- [x] Alert on failing commitment submissions, shown firing (see [`ops/alerts/`](../ops/alerts/README.md))
- [ ] A term archive and a trained Forecaster ([#142](https://github.com/educatorsRlearners/forecast-report/issues/142))
- [ ] Advisors: the role, caseload, scoped access, notes, and referrals ([#132](https://github.com/educatorsRlearners/forecast-report/issues/132)), and their screens ([#145](https://github.com/educatorsRlearners/forecast-report/issues/145))
- [ ] The guide and the evaluation ([#133](https://github.com/educatorsRlearners/forecast-report/issues/133))
- [ ] Before real students: university sign-in, the student information system, a privacy review, and retention ([#134](https://github.com/educatorsRlearners/forecast-report/issues/134))
- [ ] Google Sheets adapter and a data check against a real sheet
- [ ] Final docs pass and a new screenshot once the phases above ship ([#161](https://github.com/educatorsRlearners/forecast-report/issues/161))

The phasing in [`spec.md`](spec.md) holds the plan.
