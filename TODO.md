# To do

Status as of 2026-12-07. MVP Slices A, B, and C are merged into `refactor/forecast-report`, and `make test-all` passed before the latest changes. Since then the branch gained: a light and dark theme, wide instructor tables, student names that link to the support report, the score distribution on Class View, registrar schedules (12 to 20 credits), and the study floor that follows them. Present mode is gone.

## Now: check the MVP by hand

Rebuild first: `docker compose down -v`, then `docker compose up --build`. Use the demo logins in `_docs/deployment.md`.

- [ ] Walk the story as a person would: sign in as student `s20` (Tessa Vermeulen), read the study notice, and send a baseline with 28 hours of study for other classes. As the instructor, approve it, open the support report from her name, add a note with a goal, and refer a resource. As the student, open Resources and My focus.
- [ ] Read the Resources and My focus screens for wording: no factor name, level, or comparison to other students, and no adjective describing a student.
- [ ] Check My focus with the switch off (only the one sentence shows), then on (strengths, one focus area, a goal). The "Goal met" message appears once and not after a reload.
- [ ] Use the referral form with the keyboard alone, and resize to 375 px: focus is visible and nothing overflows.
- [ ] Look at both themes by eye. Contrast passes axe in dark mode, but nobody has looked at it.
- [ ] Decide whether the seeded workloads read well in a demo. With the registrar schedules, `s01`, `s05`, and `s06` are "could help", `s07` is exactly 60 hours, and `s02` is 90.

## Open questions

- [ ] My focus: the switch and the student page worked in every test, so the bug is not reproduced. Ask what was seen. If the switch on one student's report feels wrong for a class-wide setting, move it to Class settings.
- [ ] Prefill "Study for other classes" with the registrar minimum, so a first submit is not rejected.
- [ ] Add cache headers so a normal reload picks up a new build without a hard refresh.
- [ ] The Class view still scrolls sideways on a tablet-sized window (about 768 to 1100 px). Merge or drop a column if that bothers you.

## Next: land the refactor

- [ ] Wait for CI on PR #163 (`refactor/forecast-report` into `main`). It was mergeable on 2026-12-07 with checks running.
- [ ] Retitle PR #163 and rewrite its description: it still says "Present mode", which was removed.
- [ ] Merge #163. The deployed services follow `main`.
- [ ] Review the branches kept on purpose, then delete the ones with nothing worth keeping: `feat/180-support-report` (content differs from the main line, probably superseded), `feat/165-route-state-axe` (a work-in-progress commit), `orchestrator`, `feat/68-ci-independent-checks`, and `feat/157-route-axe-check` (also on GitHub). `feat/69-make-help-e2e` has open PR #168.
- [ ] Close issue #179 if it did not close with PR #184.

## Before real students use it

- [ ] Manual screen-reader and keyboard test (#155).
- [ ] Privacy review, retention, and backups.
- [ ] University sign-in (JWT issuance).
- [ ] Google Sheets adapter and a data check against a real sheet.
- [ ] Replace the simulated registrar schedules with a real feed. Until then, a student with no schedule still enters other classes by hand.

## Small fixes noted along the way

- [x] Bump ESLint to 10 (`eslint-plugin-jsx-a11y` needs an npm override until it declares ESLint 10 support; remove the override then).
- [ ] Install `@napi-rs/canvas`, or silence the canvas warning in the frontend tests.
- [ ] Decide whether the `VIRTUAL_ENV` warning from `uv` needs a fix in the Makefile.

## Later (labelled `post-mvp`)

- [ ] Advisor screens and advisor-scoped evaluation counts (#145, #147).
- [ ] Resource catalogue editor and referral form for advisors (#146).
- [ ] Instructor settings screen (#153) and band boundary editor (#139).
- [ ] Rename the Render services from league-table to forecast-report (#162).
- [ ] Final docs pass and new screenshot (#161).
