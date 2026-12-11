# API and auth

The endpoints and the demo authentication. [`openapi.yaml`](../openapi.yaml) is the contract.

## API

All endpoints take a Bearer token (see [Auth](#auth) below). The full contract is in [`openapi.yaml`](../openapi.yaml).

| Endpoint | Who | Purpose |
| --- | --- | --- |
| `GET /login/options` | public (no token) | Classes and student rosters (id + display name only) for the login picker |
| `GET /me` | signed in | The caller's role, display name, student ID (students only), and class IDs |
| `GET /classes` | instructor | Classes the instructor teaches |
| `GET /classes/{id}/bootstrap` | signed in (students: own class) | Weeks, criteria, weights, settings, accounts, source, and issues in one call |
| `GET /me/commitments?classId=&studentId=` | instructor, or the student themselves | Active + pending baseline, weekly updates, hours and source by week, and which weeks are editable |
| `PUT /me/commitments/baseline?classId=&studentId=` | the student themselves | Submit the full baseline: work, care, up to 10 activities (a type from the class list), up to 10 other classes, and the study plan. 422 names the broken limit (range, unknown type, study below ratio x credits, week over 120 h); 409 when the class's credits and class time are not set ("not ready yet"). Pending until an instructor decides; a new submission replaces one still waiting |
| `PUT /me/commitments/weeks/{weekNumber}?classId=&studentId=` | the student themselves | Replace one week's work, care, activity or other-class hours; no study plan (422). Current or previous week only (422), 409 with no approved baseline for the week. Takes effect at once |
| `GET /classes/{id}/commitments/settings`, `PATCH` | instructor or a student in the class (PATCH: instructor) | Class credits, class time, study ratio (1-4, half steps) and activity types (add, rename, hide; none removed). `ready` is false until credits and class time are set |
| `GET /classes/{id}/commitments/pending` | instructor | Queue of pending baselines with hours by section, activities, other classes, study plan, weekly total and workload band (under 50 h on track, 50-59.5 h could help, 60 h or more needs support) |
| `POST /classes/{id}/commitments/baselines/{baselineId}/decide` | instructor | Approve (picking the effective week) or reject a pending baseline, with an optional message of up to 500 characters; 409 if already decided. A replaced baseline still covers earlier weeks |
| `GET /classes/{id}/commitments/weekly-updates` | instructor | Every weekly update for the class, most recent first |
| `POST /classes/{id}/commitments/weekly-updates/{updateId}/reverse` | instructor | Reverse a weekly update; the week falls back to the baseline |
| `GET /classes/{id}/commitments/change-log?studentId=` | instructor | Every submission, decision (with message), weekly set and reversal with actor, role, time, and old/new values, newest first |
| `GET /classes/{id}/distribution/time?week=` | instructor, or a student in the class | Counts per range for study (this class, other classes), class time in other classes, work, care and activities, plus a separate "not reported" count. Counts only; a student's own range is marked |
| `GET /staff/digest?week=` | instructor (advisors get 403 until #132) | Digest across every class the instructor teaches: the week against the week before, rows ordered Priority support, Support recommended, Check-in could help, then back on track, each with level, focus area, status (new, still, back on track), and note and referral counts. The header sentence gives the per class baseline; `message` is set when no one needs a check-in |
| `GET /classes/{id}/students?week=` | instructor of the class | Class view: every active student who has joined by the week, with exact term-to-date score, score range, movement, forecast label and state, support level with text code, focus area and goal, weekly total hours with workload band, and baseline status. Derived on each request; student 403, unknown class 404, week outside 1 to 16 422 |
| `GET /classes/{id}/students/{sid}/support?week=` | instructor of the class | Individual support report (spec 9.5): header, factor table with class baseline and last 6 weeks, context, history, notes newest first, and referrals newest first. Week above the evaluation week 422; student 403; unknown class or student 404 |
| `POST /classes/{id}/students/{sid}/notes` | instructor | Add a private note (body 1 to 1000 characters, optional `goalAgreed` up to 140); 201, empty or too long 422 |
| `PATCH /classes/{id}/students/{sid}/notes/{nid}` | the note's author | `{goalMet: true}` sets `goalMetAt`; 409 with no goal or already met, 403 for anyone else |
| `PUT /classes/{id}/settings` | instructor | Criterion weights (normalised to 100) and score range boundaries (`scoreRanges`, 3 to 7 `{lower, upper}` ranges covering 0 to 100; 422 names the rule broken); other fields are ignored |
| `GET /classes/{id}/settings`, `PATCH` | instructor of the class | Read or switch `show_focus`, which shows My focus to the whole class (off by default). PATCH takes only `show_focus` (any other field 422) and is written to the change log |
| `POST /classes/{id}/students/{sid}/referrals` | instructor of the class | Refer a student to one or more of the class's resources with an optional message of up to 500 characters; 201 with one referral per resource. 422 for no resource, an unknown or switched-off resource, or a student not in the class. Written to the change log |
| `GET /classes/{id}/students/{sid}/referrals` | instructor of the class | One student's referrals, newest first |
| `GET /classes/{id}/resources` | instructor of the class | The resources the instructor can refer a student to, in catalogue order |
| `GET /me/resources` | a student | The class's resource directory, resources suggested for the student under a neutral heading, and the instructor's referrals with the latest message. No factor, level, band, or hours |
| `GET /me/focus?week=` | a student | My focus: `{enabled: false}` while `show_focus` is off; otherwise strengths, the one focus area and its goal, and a goal-met message when one is due. Never a level, a class comparison, notes, or referrals |
| `POST /me/focus/acknowledge?factor=&week=` | a student | Record that the goal-met message was seen, so it does not show again; 204 |
| `GET /classes/{id}/students/{studentId}/progress?week=` | instructor; a student for their own id | Term-to-date score range, gap, movement and breakdown, derived on request |
| `GET /classes/{id}/distribution/score-ranges?week=` | instructor, student of the class | Anonymous score range counts plus `noScore`; a student also gets `yourScoreRange` |
| `GET /classes/{id}/status`, `POST /classes/{id}/refresh` | signed in | Data freshness and cache refresh (rate-limited, stale fallback) |

## Auth

Every endpoint except `GET /login/options` needs `Authorization: Bearer <token>`; the server derives the role (instructor/student), student ID, and class membership from it and enforces ownership with 403s. The app has no real sign-in yet (university sign-in comes later). The sign-in screen takes an access code and lists the demo codes, labelled demo only: `i1` (the instructor), `s01` (a student in class `c1`), and `t01` (a student in class `c2`). The code is the Bearer token. The browser calls `GET /me` with it, which returns `{role, displayName, studentId?, classIds}` for any signed-in caller, so the browser never parses the token to learn the role; an unknown code gets a 401, and the screen shows "That access code was not recognised". The role is `student`, `instructor`, or `advisor`; the backend has no advisor yet (#132). The code lives in memory and `sessionStorage`, so a reload keeps the session and closing the tab ends it. There is no Admin choice: the spec makes Admin a server-configuration role, not a browser screen. The nav shows only the signed-in role's links, and the client-side role routes are a courtesy; the server enforces every role.

The demo accepts opaque tokens:

- `i1` — the instructor
- `s01` — a student in `c1` (likewise any `sNN` → `c1`, `tNN` → `c2`)
- `student:<sid>:<cid>` / `instructor:<iid>` forms (e.g. `student:s01:c1`)

For example:

```sh
curl -H "Authorization: Bearer i1" "http://localhost:8000/classes/c1/bootstrap"
```
