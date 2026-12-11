# To do

Status as of 2026-12-08. The refactor is merged: PR #163 went into `main` and `make test-all` passed on it. The MVP now has scores and progress, commitments with registrar schedules, the support report, resources and My focus, a light and dark theme, and cache headers. Study hours start at the credit minimum and cannot go lower, and Resources show only the instructor's suggestions until a toggle is opened. Present mode is gone.

## Now: check the MVP by hand

Rebuild first: `docker compose down -v`, then `docker compose up --build`. Use the demo logins in `_docs/deployment.md`.

- [x] Walk the story as a person would.
- [x] Read the Resources and My focus screens for wording: no factor name, level, or comparison to other students, and no adjective describing a student.
- [x] Check My focus with the switch off (only the one sentence shows), then on (strengths, one focus area, a goal). The "Goal met" message appears once and not after a reload.
- [x] Use the referral form with the keyboard alone, and resize to 375 px: focus is visible and nothing overflows.
- [x] Look at both themes by eye. Contrast passes axe in dark mode, but nobody has looked at it.
- [x] Decide whether the seeded workloads read well in a demo. With the registrar schedules, `s01`, `s05`, and `s06` are "could help", `s07` is exactly 60 hours, and `s02` is 90.

All of these were checked by hand on 2026-12-08.

## Open questions

- [ ] My focus: the switch and the student page worked in every test, so the bug is not reproduced. Ask what was seen. If the switch on one student's report feels wrong for a class-wide setting, move it to Class settings.
- [x] Prefill study hours with the minimum, and keep them at or above it.
- [x] Add cache headers: `index.html` is always revalidated, and hashed `/assets/` files are cached for a year.
- [ ] The Class view still scrolls sideways on a tablet-sized window (about 768 to 1100 px). Merge or drop a column if that bothers you.

## Next: tidy up after the merge

- [x] Merge PR #163. The deployed services follow `main`.
- [x] Delete the branches with nothing worth keeping (`feat/180-support-report`, `orchestrator`, and `feat/157-route-axe-check` on GitHub). Issue #179 is closed.
- [x] Merge PR #168, so `make help` lists targets with digits, such as `e2e`.
- [x] Delete `origin/refactor/forecast-report` and `origin/feat/69-make-help-e2e`, now that their PRs are merged.
- [ ] Kept on purpose until their issues are picked up: `feat/165-route-state-axe` (a work-in-progress commit for #165) and `feat/68-ci-independent-checks` (splits the CI check into independent steps, #68).
- [x] Confirm the deployed dev service picked up the merge. It sends `no-cache` for `index.html` and a one-year cache for hashed assets (checked 2026-12-08).

## Before real students use it

- [ ] Manual screen-reader and keyboard test (#155).
- [ ] Privacy review, retention, and backups.
- [ ] University sign-in (JWT issuance).
- [ ] Google Sheets adapter and a data check against a real sheet.
- [ ] Replace the simulated registrar schedules with a real feed. Until then, a student with no schedule still enters other classes by hand.

## Small fixes noted along the way

- [x] Bump ESLint to 10 (`eslint-plugin-jsx-a11y` needs an npm override until it declares ESLint 10 support; remove the override then).
- [x] Silence the canvas warning in the frontend tests (the test setup stubs `getContext`).
- [x] Fix the `VIRTUAL_ENV` warning from `uv` (the Makefile unexports it).

## Later (labelled `post-mvp`)

- [ ] Advisor screens and advisor-scoped evaluation counts (#145, #147).
- [ ] Resource catalogue editor and referral form for advisors (#146).
- [ ] Instructor settings screen (#153) and score range boundary editor (#139).
- [x] Rename the Render services from league-table to forecast-report (#162).
- [ ] Final docs pass and new screenshot (#161).
