# Features

What Forecast Report does today, in full. The [README](../README.md) summarizes it, and [Status](status.md) lists what is planned.

## Everyone

- **Sign-in with an access code** (`/app/sign-in`): the screen lists the demo codes and sends each role to its home. `GET /me` returns the role, display name, and classes, and the public `GET /login/options` lists classes and rosters for a login picker. Class screens load their weeks, criteria, and settings from `GET /classes/{classId}/bootstrap`.
- **Light and dark theme:** a header button switches the theme on every screen. A first visit follows the operating system, and the browser keeps the choice. Both themes meet WCAG AA contrast.

## Students

- **My progress** (`/app/student`): the student's term-to-date score range, the points to the next score range, the movement since last week, a forecast of where they may finish, and a breakdown by criterion for the week and the term (`GET /classes/{classId}/students/{studentId}/progress`).
- **Score range distribution** (`/app/student`): an anonymous count of the class in each score range, with the student's own score range marked (`GET /classes/{classId}/distribution/score-ranges`).
- **My commitments** (`/app/student/commitments`): the student sends a baseline of work, child care, elder care, activities, other classes, and a study plan for instructor approval, and sees the decision and its message (`GET /me/commitments`, `PUT /me/commitments/baseline`).
- **My week** (`/app/student/week`): the student updates this week's or last week's hours, sees the weekly total and workload band, and compares the week with anonymous class counts (`PUT /me/commitments/weeks/{weekNumber}`, `GET /classes/{classId}/distribution/time`).
- **Resources** (`/app/student/resources`): resources the instructor suggested, resources suggested for the student under a neutral heading, and a searchable directory (`GET /me/resources`).
- **My focus** (`/app/student/focus`): once the instructor switches it on, the student's strengths, one focus area with a goal, and a message when a goal is met (`GET /me/focus`, `POST /me/focus/acknowledge`).

## Instructors

- **Instructor home** (`/app/instructor`): the classes the instructor teaches and links to every instructor screen (`GET /classes`).
- **Class view** (`/app/instructor/class`): every student in a class with term-to-date score, score range, movement, forecast, support level, focus area, weekly total hours, and baseline status, with sorting and filters (`GET /classes/{classId}/students`).
- **Digest** (`/app/instructor/digest`): across every class taught, this week against last, listing who needs support, who could use a check-in, and who is back on track (`GET /staff/digest`).
- **Individual support report** (`/app/instructor/students/:studentId/support`): one student's factors against the class baseline over the last six weeks, context, history, notes, and referrals (`GET /classes/{classId}/students/{studentId}/support`).
- **Notes and agreed goals** (on the support report): private, timestamped notes, each with an optional agreed goal that its author can mark met. Notes never reach a student (`POST /classes/{classId}/students/{studentId}/notes`, `PATCH .../notes/{noteId}`).
- **Referrals** (on the support report): refer a student to one or more of the class's resources with an optional message (`POST` and `GET /classes/{classId}/students/{studentId}/referrals`, `GET /classes/{classId}/resources`).
- **Show My focus** (on the support report): one switch shows or hides My focus for the whole class (`GET` and `PATCH /classes/{classId}/settings`).
- **Approvals** (`/app/instructor/approvals`): the queue of pending baselines, approved with an effective week or rejected with a message; every weekly update, which the instructor can reverse; and the change log (`GET /classes/{classId}/commitments/pending`, `POST .../baselines/{baselineId}/decide`, `GET .../weekly-updates`, `POST .../weekly-updates/{updateId}/reverse`, `GET .../change-log`).
- **Class settings** (`/app/instructor/settings`): credits, class time, the study ratio, and the activity types students choose from (`GET` and `PATCH /classes/{classId}/commitments/settings`).
- **Criterion weights and score range boundaries:** set through the API only, with weights normalised to 100 and 3 to 7 score ranges covering 0 to 100 (`PUT /classes/{classId}/settings`).

## Across the app

- **Server-side rules:** scoring, support levels, and roles all run on the backend. A student can read only their own data, and the client routes are a courtesy guard.
- **Fair to missing data:** a criterion with no entry is left out and the remaining weights are rescaled, so missing data never counts as zero.
- **Data freshness:** reads are cached for 60 seconds, a failed source serves the last good snapshot marked stale, and a refresh is rate-limited (`GET /classes/{classId}/status`, `POST /classes/{classId}/refresh`).
- **Advisor home** (`/app/advisor`): a placeholder until the advisor role arrives (#132).
