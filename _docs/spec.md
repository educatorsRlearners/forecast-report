# Forecast Report: Spec Sheet

**Status:** draft for review · **Replaces:** `_docs/spec.md` (League Table) · **Repository:** `educatorsRlearners/league-table`, to be renamed `forecast-report` · **Drafted:** 1 Dec 2026 · **Revised:** 2 Dec 2026 (advisor role added)

## 1. Overview and goals

Forecast Report is a private progress and support tool for a single university class over a 16-week term. Each student sees where their own score stands, where it is likely to end up, how their week compares with their classmates' (as anonymous distributions), and which resources can help. The instructor sees every student's scores and workload, gets a weekly digest of who could use support and why, and records outreach and referrals. Advisors, who may be a student's academic advisor or staff at a support centre or programme, see the same reports for the students assigned to them and can add notes and make referrals.

It replaces League Table. The public ranking, the podium and the score adjustment for outside commitments are removed. The design follows the principles in Ocumpaugh et al. (2017), *Guidance Counselor Reports of the ASSISTments College Prediction Model* (§2).

Goals:

- **Private, not competitive.** No student ever sees another student's score, rank, score range, hours or circumstances. Students see their own results, plus anonymous class distributions as context.
- **Honest about precision.** Scores are shown to students as score ranges and the forecast as a range. Nothing implies more precision than the data supports.
- **Framed around tasks and goals.** Every flag describes the work, not the person, uses positive wording, and comes with a concrete next step.
- **Clear about expectations.** Every student, and especially a first-generation student who may not know the unwritten rules, can see how much study their credits require and what a realistic week looks like.
- **Connected to help.** Every issue the app can raise points to a resource the student can use.
- **Shared support.** The people who support a student, whether an instructor, an academic advisor or support-centre staff, work from the same picture of that student and can see each other's notes and referrals, while the student knows who they are.
- **Workload-aware.** The instructor knows each student's full week (other classes, study, work, care, extracurriculars) and can step in when it isn't realistic.
- **Transparent.** A student can see exactly how their own score, score range and forecast were worked out.
- **Data-source independent.** Scores come from a Google Sheet or a toy dataset, chosen by configuration (unchanged from League Table).

Success measures (targets to confirm):

- A student can set up their semester baseline (commitments, activities, other classes, study plan) in under 5 minutes, and update a week in under a minute.
- A student can open the breakdown of their own score in two taps.
- Every support factor shown to a student or instructor has at least one matching resource suggestion.
- First render in under 1 second and interactions in under 500 ms for 35 students over 16 weeks.

## 2. Research basis

The paper co-designed reports with school guidance counsellors and set out design principles from risk-communication research (RC) and student-feedback research (SF). This spec applies them as follows.

| Code | Principle | Where it applies here |
| --- | --- | --- |
| RC1a | Bar graphs encourage comparisons between people | No public table or bars; individual reports are tables (§9.5) |
| RC1b | Tables suit looking up individuals | Instructor's class view and individual support report |
| RC1c | Pie charts show part-to-whole for few categories | Group focus-area summary (§9.7) |
| RC1d | Keep scales the same direction | Every factor is banded so green / "+" always means better (§9.1) |
| RC1e | Related things share colours and labels | Focus area matches its factor's colour and name everywhere |
| RC1f | Duplicate information | Every colour has a text code; works in greyscale print |
| RC2a | Use familiar metaphors | Traffic-light bands |
| RC2b | Frame labels for supportive ("fail-soft") responses | Support levels describe the help to offer, not the student |
| RC3 | Show how factors interact | Legends and a worked example in settings |
| RC4 | Give baselines | Class distributions of score ranges and time; "N of M students" in reports |
| RC5 | Don't overstate precision | Score ranges, forecast ranges, banded factors |
| SF1 | Evaluate the task, not the learner | Factor labels and copy rules (§9.1, §15) |
| SF2 | Frame feedback positively | Positive labels with the opposite in brackets; strengths first |
| SF3 | Help set concrete goals | Focus area plus a goal with a task and a number |

Other points carried over from the paper: one report for one-to-one conversations and one for groups; models are correlational, so the forecast carries a caveat; users prefer simpler, less precise designs than they can read accurately, so designs are tested on what users *do*. The paper also notes that reports for academic advisors in higher education are beginning to become standard, and its counsellors used the reports in one-to-one conversations; advisors here get the same reports (§7.1). Limits of the evidence: four counsellors, a US middle-school setting, no outcome evaluation. This spec adopts the paper's communication principles, not its model.

## 3. Users and key scenarios

| Role | What they need |
| --- | --- |
| Student | Enter their commitments, activities, other classes and study plan; see their own score range, forecast, breakdown and how their week compares with classmates'; find resources |
| Instructor | Set up the class (credits, score ranges, thresholds, resources); approve baselines and give feedback; see every student's scores and workload; act on the digest; record notes and referrals |
| Advisor | See the reports of the students assigned to them across all their classes; add notes and agreed goals; refer students to resources |
| Admin / developer | Point the service at a data source and store; run it with demo data |

Scenarios:

1. **Week 1 setup.** A student enters work hours, child care, a university-team activity, two other classes with credits, and a study plan. The form explains why a 3-credit class means at least 6 hours of study a week and won't accept less. They submit it for approval.
2. **Approval with feedback.** The instructor sees a baseline totalling 63 hours a week, marked "Needs support", approves it, and attaches a message suggesting a talk with an academic adviser.
3. **Checking progress.** In week 6 a student sees "80–89", "3 points to reach 90–100", "up one score range since last week", a forecast of "80–100 likely", and how many classmates are in each score range.
4. **Finding help.** A student with child care hours sees campus childcare and a student-parent group in their suggestions, without anyone else seeing that.
5. **Monday digest.** The instructor opens the digest, sees two students who are new to "Support recommended", opens one report, sees the focus area is attendance, logs a note with an agreed goal and refers the student to advising.
6. **Group intervention.** The instructor opens the focus-area summary, sees that work handed in is the most common focus area, and posts a reminder of the next two deadlines.
7. **In class.** The instructor projects the anonymous score range counts for the week.
8. **Demo.** Someone runs the app with toy data and no network.
9. **Advisor caseload.** A support-centre advisor opens their caseload, sees a student who is new to "Support recommended" in one class, reads the instructor's note, adds their own note with an agreed goal, and refers the student to the tutoring centre. The student later sees "Suggested by your advisor".

## 4. Scores

### 4.1 Raw score (unchanged)

A student's weekly score is a weighted sum of criteria chosen by the instructor, each converted to a 0–100 scale. Weights total 100.

```latex
score_{iw} = \sum_{c} w_c \cdot n_{icw}, \qquad n_{icw} = 100 \cdot \frac{earned_{icw}}{possible_{icw}}
```

- A criterion with no entry for a student that week is excluded and the remaining weights are rescaled, so missing data is never scored as zero. The breakdown marks these cells.
- Default criteria and weights as in League Table: homework 25, attendance 20, participation 20, project scores 25, quizzes 10. The instructor can add criteria.
- There is **no adjustment for outside commitments**. The factor, rate, cap and type weights are removed.

### 4.2 Term-to-date score and score ranges

- **Term-to-date score:** the mean of the student's weekly scores for every week up to the selected week that has a score.
- **Score ranges:** the term-to-date score is placed in a score range. Boundaries are set per class by the instructor; the default is US letter-grade boundaries: 90–100, 80–89, 70–79, 60–69, 0–59.
- **Label:** score ranges are always shown as a numeric range ("80–89"), never as a letter or grade name, so they don't read as an official grade.
- **Pass mark:** the lower boundary of the lowest passing score range, 60 by default. It is used by the "On track to pass" factor (§9.1).
- Score range boundaries must be strictly increasing, cover 0–100 with no gaps, and have 3–7 score ranges.

### 4.3 Gap and movement

- **Gap to next score range:** the points the term-to-date score needs to rise to reach the next score range's lower boundary, to one decimal. It is not shown in the top score range.
- **Score range movement:** this week's score range compared with last week's term-to-date score range: "up one score range", "down one score range", "same score range" (or "up two score ranges", etc.).

### 4.4 Forecast of end-of-term score range

The forecast estimates where the term-to-date score will be after week 16 and shows it as a range of score ranges.

**Method (version 1, simple projection):**

1. It needs at least 3 scored weeks; before that, the student sees "Forecast available after N more weeks of scores", where N is 3 minus the scored weeks so far ("1 more week" when N is 1).
2. Fit a straight line to the student's weekly scores over the last 6 scored weeks (or fewer if not available). Clamp the slope to ±5 points a week.
3. Project each remaining week's score from the fitted line, clipped to 0–100.
4. Projected end-of-term score = mean of the actual weekly scores so far and the projected remaining weeks.
5. Margin = the standard deviation of the student's weekly scores × (remaining weeks ÷ 16), with a minimum of 3 points.
6. Show the score ranges that the interval [projected − margin, projected + margin] (clipped to 0–100) touches, as one range: "70–89 likely". If it touches one score range, show that score range: "80–89 likely".
7. After week 16, the forecast is replaced by the final term-to-date score range.

**Rules:**

- The forecast is always a range of score ranges, never a number.
- It always carries this caption: "A projection from your scores so far this term, assuming things carry on as they are. It is not a prediction about you, and it changes as you go."
- Students see their own forecast; the instructor sees every student's.
- The method sits behind a `Forecaster` interface so it can later be replaced by a model trained on past terms (§13). Past terms' weekly scores and final score ranges are retained (anonymised as in §14) so that becomes possible.

## 5. Commitments, other classes and study plan

### 5.1 What students enter

| Section | Fields | Limits |
| --- | --- | --- |
| Work | Hours per week | 0–80, half-hour steps |
| Child care | Hours per week | 0–80 |
| Elder care | Hours per week | 0–80 |
| Extracurricular activities | One row per activity: type (from list) and hours per week | 0–40 per activity; up to 10 activities |
| Other classes | One row per class: name or code, credits, weekly class time (lectures, labs, seminars) | Credits 0–10 per class; class time 0–20 h; up to 10 classes |
| Study plan | Planned weekly study hours for this class; planned weekly study hours for all other classes combined | Minimums in §5.3 |

- Across everything, a student's planned week is capped at 120 hours.
- Activities use a type, never free text. Default types: university team, club sport, intramural sport, student society or club, volunteering, arts or performance, religious or community group, other. The instructor can add, rename or hide types per class. A hidden type stays on existing entries.
- Other-class name or code is the only free text a student enters, limited to 40 characters. The help text says to enter a course code or short title only.

### 5.2 Baseline, weekly updates and approval

| Entry | What it is | Approval | Effect |
| --- | --- | --- | --- |
| Semester baseline | Everything in §5.1, applying to all 16 weeks | Instructor approves | Counts towards support and distributions from the week chosen at approval |
| Weekly update (optional) | Replaces the baseline's work, care, activity or other-class hours for one week | None; instructor can reverse | Takes effect immediately; logged |
| Baseline change | A new baseline mid-term | Instructor approves | Replaces the old one from the chosen week |

- **Study plan is baseline-only.** It isn't part of weekly updates. A student changes it through a baseline change.
- **Weekly updates are optional.** Students update a week only when something changes, so there is no weekly admin.
- **Edit window:** the current and previous week only, enforced by the service.
- **Before approval:** nothing counts towards support or distributions. The student's own view shows "pending approval".
- **Change log:** every submission, approval, rejection, message, weekly update and reversal is logged with who, when, and old and new values.

### 5.3 Minimum study (credit hours)

The US federal credit-hour definition (34 CFR 600.2) expects at least one hour of instruction and two hours of out-of-class work per credit each week, while letting institutions define their own equivalent.

- **This class:** the instructor sets the class's credits and weekly class time in class settings. Students can't change them.
- **Ratio:** minimum study hours per credit per week, default **2**, set by the instructor per class (between 1 and 4, in half-hour steps).
- **Minimums:**
  - This class: ratio × this class's credits (for example, 3 credits → at least 6 hours a week).
  - Other classes: ratio × the total credits of the other classes the student entered.
- **Hard floor:** the form won't accept a study plan below either minimum. The service rejects one too (HTTP 422). Changing other classes' credits recalculates the minimum; a plan that now falls short must be raised before the baseline can be submitted.
- **The registrar's schedule is the truth for other classes.** The app is told each student's classes and their credits (a simulation of the registrar feed). Math, foreign language and lab science courses are 4 credits and liberal arts courses are 3; the demo seed gives every student 12 to 20 credits in all, this class included. A scheduled student does not enter other classes: the form lists them, the server replaces whatever other classes a baseline or weekly update carries with the schedule's (one class hour a week for each credit), and the study floor for other classes is the ratio times those credits. A student with no schedule enters other classes as before.
- **Floors apply to stored data too.** Every reader (support report, scoring, distributions, the student's own view) sees at least one class hour a week per credit for other classes, and the ratio times the credits for study, for this class and for the others. A baseline saved before the floors existed, or seeded without them, is raised on read; the stored row is not rewritten.
- **Study is expected for every class.** The study plan opens with a plain notice: "You are expected to study for all of your classes, not only this one", the ratio, and the student's schedule with the weekly study its credits imply.
- **Guidance at entry:** next to each study field, a plain-language explanation shows the student's own numbers. For example: "Your 3-credit class expects at least 6 hours of study a week outside class. Your other classes add up to 12 credits, so plan at least 24 hours for them. These are minimums; many students need more." It links to the guide in §12.
- US semester credits only.

### 5.4 Instructor feedback on a baseline

- The approval queue shows each pending baseline with hours by section, each activity and its type, other classes with credits and class time, the study plan, and the week's total (§9.1, Manageable workload) with its workload band.
- The queue marks baselines whose total is in "Check-in could help" or "Needs support".
- When approving or rejecting, the instructor can attach a **message to the student** (up to 500 characters). The student sees it on their commitments screen, whether or not standing is switched on. Messages are logged.
- The instructor can also add a **private note** to the student's support report (§9.5).

## 6. What students see

All of this is the student's own data unless it says "class distribution". Nothing about another student is ever shown.

### 6.1 My progress (always on)

- **Score range:** the term-to-date score range, such as 80–89, with "as of week N".
- **Gap to next score range** and **score range movement** (§4.3).
- **Forecast:** the end-of-term score range forecast with its caption (§4.4).
- **Breakdown:** for the selected week and for term to date: each criterion's earned, possible and weight, the exact score, and which score range it falls in. Missing cells are marked. The breakdown comes from the same calculation as the score range, so the parts always add up.
- **Class score range distribution:** anonymous counts of classmates in each score range for the selected week ("6 students in 80–89"), with the student's own score range marked for them only. Students with no score that week are counted as "no score yet".
- **Week selector** for weeks 1–16; the default is the most recent completed week.

### 6.2 My week (always on)

- The student's own baseline, weekly updates, approval status and instructor messages.
- **How my week compares:** for each category, the class distribution in coarse ranges, with the student's own range marked:

| Category | Ranges (hours a week) |
| --- | --- |
| Study for this class | 0–9, 10–19, 20–29, 30+ |
| Study for other classes | 0–9, 10–19, 20–29, 30+ |
| Class time in other classes | 0, 1–5, 6–15, 16+ |
| Work | 0, 1–5, 6–15, 16+ |
| Care (child and elder care combined) | 0, 1–5, 6–15, 16+ |
| Extracurricular activities (all combined) | 0, 1–5, 6–15, 16+ |

- Distributions use approved baselines with this week's weekly updates. Students without an approved baseline are shown as "not reported", never as 0.
- Counts only, never names, and never a single student's exact hours. Distributions show no activity types or class names.

### 6.3 My focus (off by default; instructor switches on per class)

- **Strengths first:** factors that are on track, as a list.
- **One focus area with a goal** (§9.4), worded around the task.
- **Goal met:** when a focus area clears, a one-time acknowledgement ("Goal met: attendance is back above 70%").
- No support level name, no class comparison, no notes.
- While it is off, the student sees "Your instructor will share this after you've had a chance to talk."

### 6.4 Resources (always on)

- The resource directory, plus **suggested for you** (matched to the student's own factors and commitments) and **suggested by your instructor or advisor** (referrals). See §10.
- **Your advisors:** the name and label of each advisor assigned to the student, so they know who can see their reports.
- Suggestions appear even while My focus is off. They are worded neutrally ("Resources for students with caring responsibilities"), never as a judgement.

### 6.5 Guide (always on)

Plain-language guidance for every student (§12).

## 7. What instructors and advisors see

| View | Contents |
| --- | --- |
| Class view | Private table of every student: exact term-to-date score, score range, score range movement, forecast range, support level, focus area, weekly total hours and its workload band, approval status. Sortable by name, score, score range, support level or workload (sorting by a single criterion is post-MVP). Filter by score range, support level or focus area |
| Student breakdown | The same breakdown the student sees, plus their full commitments, activities, other classes, study plan and the change log |
| Digest | §9.6 |
| Individual support report | §9.5 |
| Focus areas | §9.7 |
| Approvals | §5.4 |
| Resources | §10 |
| Evaluation | §11 |
| Settings | §13 |


### 7.1 Advisors

**Who counts as an advisor.** One role covers two kinds of person: a student's **academic advisor**, and **staff at a support centre or programme** (for example a scholars or first-generation programme, where a student is supported by a network of campus offices and mentors). Each assignment carries a label (academic advisor, programme advisor, support-centre staff) that the student and instructor can see.

**Assignment.**

- **In a real deployment, the university's student information system is the source of truth** for which advisors are tied to which students. This project is a toy, so the Google Sheet roster stands in for it, behind an `AdvisorDirectory` interface (§17). Nothing in the app edits assignments.
- A student can have several advisors, and an advisor can have many students, in any number of classes.
- An advisor sees only students assigned to them. Any other student returns HTTP 403.
- Assignment changes take effect at the next refresh of the advisor directory (§17). Removing an assignment removes access at that point.

**What an advisor sees.** For each assigned student, everything the instructor sees: the class-view row, breakdown, forecast, support report, full commitments, activities, other classes and study plan, instructor messages, change log, and every note and referral. They never see unassigned students, the class view of other students, or the instructor's settings.

**Advisor views.**

| View | Contents |
| --- | --- |
| Caseload | Table of assigned students across classes with score, score range, movement, forecast, support level, focus area, workload band and approval status; sortable and filterable as the class view is |
| Student report | The individual support report (§9.5) and the student breakdown |
| Digest | §9.6, limited to assigned students |
| Focus areas | §9.7, limited to assigned students |
| Evaluation | §11 counts for the advisor's own caseload |

**What an advisor can do.**

- Add private notes with an optional agreed goal, and mark the goal met on their own notes (§9.5).
- Refer a student to resources, with an optional short message (§10.4).

**What an advisor cannot do.** Approve or reject baselines, send baseline messages, reverse weekly updates, change class settings, edit the resource catalogue, switch My focus on, or enter anything on a student's behalf.

**Notes between staff.** Every note shows its author and role. A note is visible to the instructor and to all advisors assigned to that student, and never to the student. Advisors' notes are not private from the instructor.

**What students see.** Their advisors' names and labels (§6.4), referrals from an advisor labelled "Suggested by your advisor", and a first-use notice naming everyone who can see their data (§18). Students never see notes.

**Sign-in.** Advisors have a personal access code in demo mode and use university sign-in before real use, like other roles.

## 8. Present mode (removed)

Present mode was removed after the MVP check: it added nothing the class view does not. The class view now shows the anonymous score range distribution for the selected week above the table of students.

## 9. Support

### 9.1 Factors

A factor is a task-level measure with a positive label, its opposite in brackets, and three bands: **on track** (green, "+"), **could help** (amber, "avg") and **needs support** (red, "−"). Defaults below; the instructor can tune cut points per class.

| Key | Label (opposite) | Measure | Needs support | Could help | On track |
| --- | --- | --- | --- | --- | --- |
| `steady_progress` | Steady progress (falling scores) | Consecutive weeks of falling weekly score | Fell 3+ weeks running | Fell 2 weeks running | Otherwise |
| `work_submitted` | Work handed in (missed assignments) | % of set homework handed in, term to date | < 80% | 80–94% | ≥ 95% |
| `attendance` | Attendance (missed sessions) | Attendance %, term to date | < 70% | 70–84% | ≥ 85% |
| `participation` | Participation (quiet in class) | Participation %, term to date | < 50% | 50–69% | ≥ 70% |
| `on_track_to_pass` | On track to pass (below pass mark) | Term-to-date score vs pass mark | < pass mark | Pass mark to pass mark + 9 | ≥ pass mark + 10 |
| `records_complete` | Records complete (missing weeks) | Consecutive recent weeks with no entries for this student | 2+ weeks | 1 week | 0 |
| `manageable_workload` | Manageable workload (heavy week) | Weekly total hours (below) | ≥ 60 h | 50–59.5 h | < 50 h |

**Weekly total hours** = this class's class time + planned study for this class + class time in other classes + planned study for other classes + work + child care + elder care + all extracurricular activities. It uses the approved baseline plus that week's weekly updates. A student without an approved baseline has no workload band and is shown as "not reported".

Rules:

- **Same direction:** on every factor, the better band is always green with "+". Settings that would invert this are rejected (HTTP 422).
- **Data gaps:** if *no* student has entries for a week, `records_complete` ignores that week and the data-check panel shows the gap instead.
- **Active switches:** the instructor can switch any factor off for their class. Switched-off factors don't count and aren't shown.
- **Legend:** every view that shows factors has a legend with one plain sentence per factor saying what it measures and how its band is set.

### 9.2 Support levels

| Level | Default rule | Colour · text |
| --- | --- | --- |
| On track | No factor in needs support, and at most 1 in could help | Green · + |
| Check-in could help | 1 factor in needs support, or 2+ in could help | Light green · avg |
| Support recommended | 2 factors in needs support | Orange · − |
| Priority support | 3+ factors in needs support | Red · − − |

- Levels describe the support the instructor should offer. They are never shown to students.
- **What would move this up a level:** the report names the single factor and band change that would improve the level most simply, for example "Attendance back to 70% would move this to Check-in could help".
- The level is a band, never a number.

### 9.3 Context shown to the instructor

Beside the factors, the support report shows: weekly total hours by category; each activity with its type; other classes with credits; the study plan against its minimums; and any instructor messages. Child care and elder care hours also trigger resource suggestions (§10).

### 9.4 Focus area and goal

- **Focus area:** the active factor in the lowest band. Ties go to the factor furthest below its band's upper cut point (normalised by band width), then to the order in §9.1.
- **MVP interim (issue #181):** only a needs-support factor can be a focus area; a could-help factor never is, so a student whose factors are all on track or could help shows "No focus area: all on track". The level still counts could-help factors (§9.2). The full rule above returns after the MVP.
- **Tie rule (MVP):** the focus area is the needs-support factor with the greatest depth into its band, as an exact fraction. For work handed in, attendance and participation, depth is (cut point - value) / cut point. For on track to pass it is (pass mark - score) / pass mark; for steady progress, (falling weeks - 2) / 3; for records complete, (missing weeks - 1) / 2; for manageable workload, (hours - 60) / 60. Equal depths go to the order in §9.1, steady progress first and manageable workload last.
- No focus area when every factor is on track: "No focus area: all on track".
- **Goal:** each focus area generates a concrete goal with a task and a number, from the cut points:
  - Work handed in: "Hand in the next 2 homework tasks to reach 80%."
  - Attendance: "Attend the next 3 sessions to bring attendance to 70%."
  - Participation: "Contribute in each of the next 2 sessions."
  - On track to pass: "Average 62 or more over the next 2 weeks to pass the 60 mark."
  - Steady progress: "Aim to beat last week's score of 68 this week."
  - Records complete: "Check with your instructor that this week's work has been recorded."
  - Manageable workload: "Talk with your instructor about bringing your week under 50 hours." (advisors are cut from the MVP)
- **Goal numbers (MVP):** N, the count of homework tasks or sessions, is the smallest count that reaches the cut point if every item is done, but never more than two weeks of items (homework: twice the criterion's weekly possible; sessions: twice the weekly possible). When the cap applies, the goal says "toward": "Hand in the next 10 homework tasks to move work handed in toward 80%." For on track to pass, A is the smallest whole number so that (sum of weekly scores + 2A) / (scored weeks + 2) reaches the pass mark; if A is above 100 the goal reads "Talk to your instructor about a plan to reach the pass mark." For steady progress, X is the selected week's weekly score to one decimal.
- **Other MVP decisions (issue #181):** cut points are fixed at the §9.1 defaults, with the pass mark taken from the class score ranges; there are no settings or active switches yet. Records complete counts consecutive weeks ending at the selected week with no entries for the student; weeks before the student joined stop the count, and a week in which no student in the class has entries is skipped. A `not_reported` factor (no approved baseline, or no criterion for it in the class) counts in neither column of the level. Digest status: new is above On track now and On track the week before (or week 1, or joined after last week); still is above On track both weeks; back on track is above On track last week and On track now. A back-on-track row names last week's focus area and how it reads now ("Back on track: attendance now 78%." for a percentage; "Back on track: weekly score no longer falling.", "Back on track: this week's work is recorded.", "Back on track: this week is under 50 hours." and "Back on track: term score now 64.2, at or above the pass mark." for the others) or, with none, reads "Back on track this week." The digest header counts students with a focus area among the active students who have joined by the selected week. Class view sorting and filtering run in the browser over the full list. The digest is for instructors only (advisors get 403 until #132).
- Goals never name a trait. They are shown to the student only when My focus is on (§6.3).

### 9.5 Individual support report (instructor)

- **Header:** name, week, support level, focus area and goal, what would move it up a level, forecast range.
- **Factor table:** label (opposite), band chip (colour and text), exact value with unit, class baseline ("Attendance: needs support · 3 of 24 students"), and the last 6 weeks as values. No bar charts.
- **Context:** §9.3.
- **History:** weekly support level and focus area for the term.
- **Notes:** timestamped outreach notes, written by the instructor or an assigned advisor. Each shows its author and role and is visible to the instructor and the student's advisors, never to the student. **MVP (issue #180):** notes are written and read by the instructor only (the author role column accepts `advisor` for #132, but no advisor path exists), only the note's author can mark its goal met, and there is no way to edit, delete or un-mark. The change log records "Note added" and "Goal marked met" without the note or goal text. Each can have an optional **goal agreed** (up to 140 characters) that can be marked met. The prompt reads "What was discussed and what support was offered".
- **Referrals:** referred resources and when (§10.4). **MVP:** the report carries `referrals: []` and an empty labelled section; referrals arrive in Slice C (#179).
- **What would move it up a level (MVP):** the one factor change that lifts the level most (the factor nearest its cut point, then the §9.1 order), worded "Attendance back to 70% would move this to Check-in could help"; "More than one change is needed" when no single change lifts the level; none for On track.
- **Caption:** "These factors are rules applied to this class's data, not a prediction about the student. Use them to start a conversation."

### 9.6 Digest

- Covers every class the instructor teaches. The selected week is compared with the one before.
- Each row shows the support-level chip, focus area, status (new, still, back on track) and the count of notes and referrals.
- Ordered Priority support → Support recommended → Check-in could help → back on track. Back-on-track rows are framed as progress: "Back on track: attendance now 78%."
- The header gives the baseline: "4 of 24 students have a focus area this week."
- Advisors get the same digest for their assigned students, across classes. The baseline counts their caseload.

### 9.7 Group focus-area summary (instructor)

- Pick a class, a week and a group: all students, a support level, a score range, or a digest status. Advisors see the same view for their assigned students only.
- A pie or donut chart of focus areas in the group (at most 7 factors plus "no focus area"), in the same colours and labels as the report, always with a table of factor, count and %.
- Class baseline: "In the whole class, the most common focus area is Attendance (7 of 24)."
- Each slice or row links to its students.
- One suggested class-wide action per factor that does no harm if it doesn't apply to everyone (for example, "Post a reminder of the next two deadlines"), editable in settings, with linked resources (§10).

## 10. Resources

### 10.1 Catalogue

The app ships a starter catalogue. Each class gets its own copy, and the instructor fills in the real details. Each resource has: name, plain-language description, category, location or link, hours, contact, cost, who it's for, and an on/off switch for the class.

- **Placeholders hidden:** a shipped resource is hidden from students until the instructor has filled in its contact or link and switched it on. Students never see a placeholder contact.
- The instructor can add resources specific to the class (for example, this class's study group or office hours).

### 10.2 Categories and triggers

| Trigger | Suggested resources |
| --- | --- |
| Work handed in | Study groups, tutoring, academic or time-management coaching |
| Attendance | Academic advising, dean of students, health services |
| Participation | Public speaking coaching, guide to office hours |
| On track to pass | Tutoring, maths centre, writing centre, study groups, office hours |
| Steady progress | Tutoring, academic coaching, counselling and wellbeing |
| Manageable workload | Academic advising (course load), financial aid, time-management coaching |
| Child care hours > 0 | Campus childcare, childcare subsidies, student-parent groups |
| Elder care hours > 0 | Caregiver support groups, counselling |
| Work hours > 0 | Financial aid, emergency funds, on-campus jobs |
| Activity type: university team | Athletics academic support |
| Always in the directory | Counselling, basic needs (food pantry, housing), disability services, first-generation student programmes, library, IT help, office hours |

- Factor triggers fire when the factor is in could help or needs support. Commitment triggers fire when hours are above 0 in the approved baseline or the current week.
- The instructor can change the trigger-to-resource mapping per class.

### 10.3 What the student sees

- **Directory:** every switched-on resource, grouped by category, searchable.
- **Suggested for you:** resources matched to the student's own triggers, worded neutrally, with no factor names or levels.
- **Suggested by your instructor or advisor:** referrals (§10.4), each labelled with who made it.
- Suggestions are visible only to that student.

### 10.4 Referrals

- From a support report, the instructor or an assigned advisor can refer a student to one or more resources, with an optional short message.
- The student sees the referral under "Suggested by your instructor" or "Suggested by your advisor".
- Referrals are logged and counted in evaluation (§11).

## 11. Evaluation

An instructor page per class and term, with in-app counts only. Advisors see the same counts for their own caseload.

- Goals agreed and goals marked met
- Focus areas that cleared, and median weeks to clear
- Notes logged and referrals made, by resource category and by role (instructor or advisor)
- Students moving between support levels, week on week
- Students with an approved baseline, and the share whose week is in each workload band

These are aggregate counts. They don't measure whether a resource was used and make no claim about causes. They support the paper's next step: checking whether the reports help.

## 12. Guidance for every student

Plain-language guidance, written so a first-generation student needs no prior knowledge of how university works. Nobody is asked whether they are first-generation; everyone gets the same guidance.

- **Credit hours:** what a credit is, the 2-hours-per-credit expectation, with the student's own numbers.
- **Planning a week:** a worked example of a realistic week, and what to do when it doesn't add up.
- **Office hours:** what they are, that they are for everyone, and what to bring.
- **Reading your progress:** what score ranges, gap, movement and the forecast mean, and why the forecast is a range.
- **Using resources:** that the services are for every student, not only those in difficulty.
- **Glossary:** credit, syllabus, office hours, adviser, academic standing and other common terms.

Writing rules: short sentences, no jargon without a definition, about a US grade 8 reading level, with the same task-focused framing as §15.

## 13. Settings (instructor, per class)

| Setting | Default |
| --- | --- |
| Criteria and weights | As §4.1 |
| Score range boundaries | 90 / 80 / 70 / 60 |
| This class's credits and weekly class time | Required before students can submit a baseline |
| Study ratio (hours per credit) | 2 |
| Activity types | §5.1 list |
| Factor cut points and active switches | §9.1 |
| Level rules | §9.2 |
| Group actions per factor | Shipped text |
| Resources and trigger mapping | §10 |
| Show My focus to students | Off |

The settings dialog explains how factors combine into a level, with one worked example. Changing a setting recomputes every affected week.

## 14. Data model

The service reads scores from the Google Sheet and keeps everything else in its own database. Scores, score ranges, forecasts, factors and levels are derived, never stored.

| Entity | Key fields | Where |
| --- | --- | --- |
| Class | id, external_id, name, term_id | Sheet |
| Student | id, external_id, class_id, display_name, active | Sheet |
| Advisor | id, external_id, display_name | Sheet (toy stand-in for the university database) |
| Advisor assignment | student_id, advisor_id, label (academic advisor, programme advisor, support-centre staff) | Sheet (toy stand-in for the university database) |
| Criterion | id, class_id, key, label, unit, sort_order | Sheet |
| Week | id, term_id, week_number (1–16), start_date, end_date | Sheet |
| Entry | id, student_id, criterion_id, week_id, earned, possible, recorded_at | Sheet, read-only |
| Account | id, role (instructor, advisor, student), student_id or advisor_id, access_code_hash | App DB |
| Class settings | class_id, credits, class_time_hours, study_ratio, score_range_boundaries, criterion weights, factor cut points and switches, level rules, group actions, activity types, show_focus | App DB |
| Baseline | id, student_id, hours {work, childcare, eldercare}, activities [{type, hours}], other_classes [{name, credits, class_time_hours}], study {this_class, other_classes}, status (pending, approved, rejected, superseded), effective_from_week, submitted_at, decided_by, decided_at | App DB |
| Weekly update | id, student_id, week_number, hours, activities, other_classes (not study), entered_at, reversed_by, reversed_at | App DB |
| Instructor message | id, baseline_id, student_id, body (≤500), created_by, created_at | App DB |
| Note | id, author_id, author_role (instructor, advisor), class_id, student_id, body, goal_agreed (≤140), goal_met_at, created_at | App DB |
| Resource | id, class_id, category, name, description, location, link, hours, contact, cost, audience, enabled, is_placeholder | App DB |
| Trigger mapping | class_id, trigger_key, resource_ids | App DB |
| Referral | id, referrer_id, referrer_role (instructor, advisor), student_id, resource_id, message, created_at | App DB |
| Change log | id, actor_id, actor_role, action, student_id, week_id, old_values, new_values, at | App DB |
| Term archive | term_id, class_id, pseudonymous student key, weekly scores, final score range | App DB; for a future trained forecaster |

## 15. Wording rules

- No screen uses: "risk", "at risk", "flagged", "failing", "weak", "poor", "attempted", "lazy", "behind", or any adjective describing a student.
- Factor labels are positive, followed by their opposite in smaller text in brackets.
- Copy describes the work: "Your work handed in: 6 of 8 tasks", not "You missed 2 assignments".
- Every colour has a text equivalent.
- A frontend test checks for the banned words.

## 16. API

All endpoints run through the FastAPI service, which enforces roles. `openapi.yaml` is the contract, checked by the contract test.

| Endpoint | Who | Returns or does |
| --- | --- | --- |
| `GET /classes` | Instructor | The instructor's classes |
| `GET /classes/{c}/bootstrap` | Instructor, student (own class) | Weeks, criteria, settings visible to the caller, data-source info |
| `GET /classes/{c}/students?week=` | Instructor | Class view rows (§7) |
| `GET /classes/{c}/students/{s}/progress?week=` | Instructor; assigned advisor; student (own) | Score range, gap, movement, forecast, breakdown |
| `GET /classes/{c}/students/{s}/commitments` | Instructor; assigned advisor | Full baseline, weekly updates, activities, other classes, study plan |
| `GET /classes/{c}/distribution/score-ranges?week=` | Instructor, student | Anonymous score range counts |
| `GET /classes/{c}/distribution/time?week=` | Instructor, student | Anonymous time ranges by category; the caller's own range if a student |
| `GET /me/commitments?classId=` | Student | Own baseline, weekly updates, status, messages, minimums |
| `PUT /me/commitments/baseline?classId=` | Student | Submit a baseline (422 if below study minimums or over limits) |
| `PUT /me/commitments/weeks/{n}?classId=` | Student | Weekly update within the edit window |
| `GET /classes/{c}/approvals` | Instructor | Pending baselines with totals and workload band |
| `POST /classes/{c}/approvals/{id}` | Instructor | Approve or reject, effective week, optional message |
| `POST /classes/{c}/weekly-updates/{id}/reverse` | Instructor | Reverse a weekly update |
| `GET /classes/{c}/commitments/change-log` | Instructor; assigned advisor (requires `studentId`) | Change log |
| `GET /staff/digest?week=` | Instructor (their classes); advisor (their caseload) | Digest (§9.6) |
| `GET /classes/{c}/students/{s}/support?week=` | Instructor; assigned advisor | Individual support report |
| `GET /me/focus?classId=` | Student | Strengths, focus area, goal, goal-met (or "not shared yet") |
| `GET /me/advisors?classId=` | Student | Name and label of each assigned advisor |
| `GET /classes/{c}/focus-areas?week=&group=` | Instructor; advisor (assigned students only) | Group summary |
| `GET /advisor/caseload?week=` | Advisor | Assigned students across classes (§7.1) |
| `POST /classes/{c}/students/{s}/notes` | Instructor; assigned advisor | Add a note |
| `PATCH /classes/{c}/students/{s}/notes/{id}` | Note's author (instructor or advisor) | Mark the agreed goal met |
| `GET /classes/{c}/resources` | Instructor (all); student (enabled only) | Directory |
| `PUT /classes/{c}/resources/{id}` | Instructor | Create or edit a resource |
| `GET /me/resources?classId=` | Student | Directory, suggested for you, suggested by your instructor |
| `POST /classes/{c}/students/{s}/referrals` | Instructor; assigned advisor | Refer a student to resources |
| `GET /classes/{c}/evaluation?term=` | Instructor | §11 counts |
| `GET`, `PUT /classes/{c}/settings` | Instructor | §13 |
| `GET /classes/{c}/status`, `POST /classes/{c}/refresh` | Instructor, student | Cache status; refresh (rate-limited) |

Renamed or removed from League Table: `/risk` → `/support`, `/risk-settings` → part of `/settings`, `/me/standing` → `/me/focus` and `/me/resources`, `/ranking` and `/explainer` removed, `/instructor/digest` → `/staff/digest`.

Advisors have no access to approvals, reversals, settings, resource editing or evaluation for classes, apart from the caseload variants listed. The service checks each advisor request against the sheet's assignments and returns 403 for any student not assigned to the caller.

## 17. Data layer

Unchanged from League Table except as noted: `DataSource` (Google Sheet or toy scores, read-only) and `AppStore` (Postgres or memory), chosen by configuration and covered by the same contract suites; the sheet cache, retries, data check and refresh limit; and the `IdentityProvider` with access codes for demo only. New: a `Forecaster` interface with the simple projection as its first implementation. Advisor assignments are read through a read-only `AdvisorDirectory` interface, with the same toy and real adapter pattern as `DataSource`. The toy adapter reads an **Advisors** tab (advisor_id, display_name) and an **Advisor assignments** tab (student_id, advisor_id, label) in the sheet, or the seeded dataset in toy mode; the data check lists unknown IDs. A real adapter would read the university's student information system, with no change to scoring, support or UI code. The service resolves an advisor's access from the directory on each refresh.

**Toy seed** additions: an academic advisor and a support-centre advisor, a student with two advisors, an advisor with students in two classes, a student with no advisor, notes from both roles, an advisor referral; students with each score range and score range movement; a forecast spanning one score range and one spanning two; fewer than 3 scored weeks; each factor in each band; a three-way focus-area tie; all on track; a class-wide missing week; baselines with activities of several types, the registrar's other classes (3 hours a credit on top of class and study), study plans at the minimum, and weeks below 50, between 50 and 59.5, and 60 or more hours; a pending baseline, a rejected one with a message, and a reversed weekly update; resources with placeholders and filled-in details; notes with goals met and not met; referrals.

## 18. Non-functional requirements

- **Personal data:** the app now holds work, care, activity types, other classes and study plans. Only the student, their instructor and any advisors assigned to them see an individual's data. At first use, students are told in plain language who can see what, including that advisors can see their reports. Classmates see coarse anonymous distributions. The only free text a student enters is other-class names.
- **Small classes:** distributions use coarse ranges with no minimum count. In small classes a range may contain one student, so the instructor is told this in settings.
- **Retention:** commitments, messages, notes, referrals and the change log are deleted a set number of days after the term ends, or sooner on request. Students can export their own data. The term archive keeps only pseudonymous scores and score ranges.
- **Real use:** access codes are for demo data only. Before real students enter real data, switch to university sign-in, replace the sheet-based advisor assignments with the university's student information system, and have the institution's data-protection contact review the design. This spec is not legal advice.
- **Accessibility:** WCAG 2.2 AA; 4.5:1 text contrast; full keyboard use; real table semantics; no information by colour alone; charts always have a table.
- **Performance:** as in §1.
- **Compatibility:** current Chrome, Edge, Safari and Firefox; phones, tablets, laptops; 1920×1080 and 1280×720 projection.

## 19. Removed from League Table

Public ranking and rank numbers; podium; score bars; rank movement; gap to next rank; reveal countdown; week replay; streaks, badges and banners; head-to-head comparison; top-N and most-improved boards; criterion picker for ranking; name display modes and privacy toggle (no names are projected); tie rules; the commitment adjustment (type weights, rate, cap, factor, capped-at-100 rules); the adjustment explainer; the "heavy outside commitments" risk signal (replaced by Manageable workload).

## 20. Migration and phasing

The work is a refactor of the existing repository, not a new project.

| Phase | Scope | Done when |
| --- | --- | --- |
| 0. Prepare | Tag `v1-league-table`; rename the repo to `forecast-report`; update Render services, badges and README; replace `_docs/spec.md` with this spec | Old version recoverable by tag; CI green under the new name |
| 1. Remove | Delete ranking, podium, animations, adjustment and their tests and endpoints | `make check` passes with no ranking or adjustment code left |
| 2. Scores | Term-to-date score, score ranges, gap, movement, breakdown, class score range distribution | Score ranges and gaps match hand calculations for the seed |
| 3. Forecast | `Forecaster` interface and simple projection | Forecast ranges match hand calculations for the seed |
| 4. Commitments | Activities, other classes, study plan with minimums, approval messages, time distributions | A plan below the minimum is refused by form and API; distributions never expose one student's exact hours |
| 5. Support | Factors, levels, focus area, goals, report, digest, group summary, My focus switch | Bands, levels and focus areas match hand calculations for the seed |
| 6. Resources | Catalogue, triggers, directory, suggestions, referrals | Every active factor and commitment trigger has at least one resource suggestion in the seed |
| 7. Advisors | Advisor role, `AdvisorDirectory` with sheet and toy adapters, caseload, scoped access, notes and referrals by advisors, "your advisors" for students | An advisor sees only assigned students; removing an assignment removes access at the next refresh; advisor referrals reach the student |
| 8. Guide and evaluation | §11, §12 | Guide passes the reading-level check; evaluation counts match the seed |
| 9. Before real students | University sign-in, an `AdvisorDirectory` adapter for the university's student information system, privacy review, retention, backups | Real students can enter real data safely, and advisor access comes only from the university's records |

Each phase is broken into GitHub issues groomed with `_docs/task_template.md` and run through `_docs/process.md`. Phases 2–3 and 4 can run in parallel after phase 1; 5 depends on 2 and 4; 6 depends on 5; 7 depends on 5 and 6.

## 21. Acceptance checklist

- [ ] No response to a student contains another student's score, score range, forecast, hours, activities, classes, notes or support data.
- [ ] The class view shows the score range distribution as anonymous counts per score range.
- [ ] Score ranges, gaps, movement and the breakdown match hand calculations, and the breakdown adds up to the score.
- [ ] Students see score ranges as numeric ranges only, never letters.
- [ ] The forecast is always a range of score ranges with its caption, and is unavailable before 3 scored weeks.
- [ ] The commitment adjustment is gone: a student's score never depends on their hours.
- [ ] A study plan below 2 × credits (or the class's ratio) is refused by both the form and the API, with guidance showing the student's own numbers.
- [ ] Weekly total hours include every category listed under Manageable workload in §9.1 (class time and study for all classes, work, care and activities), and the 50 h / 60 h bands apply.
- [ ] Nothing counts towards support or distributions until a baseline is approved, and the effective week is respected.
- [ ] Instructor messages reach the student even when My focus is off.
- [ ] Time distributions count "not reported" separately and never show a single student's exact hours.
- [ ] Every factor in could help or needs support, and every commitment trigger, produces at least one resource suggestion when resources are filled in.
- [ ] Placeholder resources are never shown to students.
- [ ] My focus is off by default and shows "not shared yet" until switched on.
- [ ] No screen contains a banned word from §15.
- [ ] Every colour has a text equivalent, and greyscale screenshots stay readable.
- [ ] `openapi.yaml` matches the running app; `make check` and `make test-all` pass.
- [ ] Every change to commitments, approvals, messages, reversals, notes and referrals appears in the change log.
- [ ] An advisor sees only the students assigned to them in the roster; any other student returns 403.
- [ ] Removing an assignment in the advisor directory removes the advisor's access at the next refresh, and swapping the directory adapter needs no code changes outside the adapter.
- [ ] An advisor sees everything the instructor sees for an assigned student, can add notes and referrals, and cannot approve, reject, reverse, change settings or edit resources.
- [ ] Notes show their author and role, are visible to the instructor and assigned advisors, and never reach a student.
- [ ] Students can see who their advisors are, and a referral from an advisor is labelled "Suggested by your advisor".
- [ ] Students are told at first use that instructors and advisors can see their reports.
- [ ] WCAG 2.2 AA checks pass.

## 22. Defaults to confirm

These were set as defaults during review and can be changed without reworking the design:

1. Factor cut points (§9.1) and level rules (§9.2).
2. Forecast parameters: 6-week fit, ±5 points-a-week slope clamp, minimum 3-point margin.
3. Time-distribution ranges (§6.2).
4. Limits: 10 activities, 10 other classes, 0–40 h per activity, 120 h per week.
5. Starter resource catalogue and trigger mapping (§10.2).
6. Retention period after term end (§18).
7. Notes are shared between the instructor and advisors, with the author shown (§7.1). The alternative is notes visible only to their author.
8. Opening a student's report as an advisor is written to the change log and the instructor can see it. This is not yet in the requirements above.
9. Advisors cannot send baseline messages or edit the resource catalogue (§7.1).

## 23. Sources

- Ocumpaugh, J., Baker, R. S., San Pedro, M. O. C. Z., Hawn, M. A., Heffernan, C., Heffernan, N., & Slater, S. A. (2017). *Guidance Counselor Reports of the ASSISTments College Prediction Model (ACPM).* LAK '17, 479–488. https://doi.org/10.1145/3027385.3027435
- 34 CFR 600.2, definition of "credit hour", eCFR: https://www.ecfr.gov/current/title-34/subtitle-B/chapter-VI/part-600/subpart-A/section-600.2
- Google Sheets API usage limits: https://developers.google.com/workspace/sheets/api/limits
- Cal Poly Scholars, an example of a programme that supports students through a network of campus offices and mentors: https://scholars.calpoly.edu/