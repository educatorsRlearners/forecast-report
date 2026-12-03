"""Support factors, levels, focus area and goal (spec 9.1 to 9.4). Pure functions, no I/O.

Nothing here is stored. Callers pass plain numbers; depths are exact `Fraction`s so ties are exact.

MVP decisions the spec leaves open (issue #181, recorded in spec 9.4):
- Cut points are the constant table `CUT_POINTS`; settings can replace it later without changing signatures.
- The focus area is a needs-support factor only, the one furthest into its band (`depth`), then 9.1 order.
- Goal numbers are capped at two weeks of items; a capped goal says "toward".
"""

from __future__ import annotations

import math
from dataclasses import dataclass, replace
from fractions import Fraction

ON_TRACK, COULD_HELP, NEEDS_SUPPORT, NOT_REPORTED = "on_track", "could_help", "needs_support", "not_reported"
CODES = {ON_TRACK: "+", COULD_HELP: "avg", NEEDS_SUPPORT: "-", NOT_REPORTED: "n/a"}

# key, positive label, opposite label. The order is the 9.1 order, used to break ties.
FACTORS: list[tuple[str, str, str]] = [
    ("steady_progress", "Steady progress", "falling scores"),
    ("work_submitted", "Work handed in", "missed assignments"),
    ("attendance", "Attendance", "missed sessions"),
    ("participation", "Participation", "quiet in class"),
    ("on_track_to_pass", "On track to pass", "below pass mark"),
    ("records_complete", "Records complete", "missing weeks"),
    ("manageable_workload", "Manageable workload", "heavy week"),
]
FACTOR_ORDER = [key for key, _, _ in FACTORS]
LABELS = {key: (label, opposite) for key, label, opposite in FACTORS}

# (needs support below, could help below) for the percentage factors; the same pair is the number of
# weeks (3 and 2 falling, 2 and 1 missing) or hours (60 and 50) for the others. Pass mark is separate.
CUT_POINTS: dict[str, tuple[Fraction, Fraction]] = {
    "work_submitted": (Fraction(80), Fraction(95)),
    "attendance": (Fraction(70), Fraction(85)),
    "participation": (Fraction(50), Fraction(70)),
    "steady_progress": (Fraction(3), Fraction(2)),
    "records_complete": (Fraction(2), Fraction(1)),
    "manageable_workload": (Fraction(60), Fraction(50)),
}
PASS_MARK_MARGIN = Fraction(10)  # on track from pass mark + 10
GOAL_WEEKS = 2  # a goal never asks for more than two weeks of items
MAX_AVERAGE_GOAL = 100

LEVELS = [
    ("on_track", "On track", "+"),
    ("check_in", "Check-in could help", "avg"),
    ("support_recommended", "Support recommended", "-"),
    ("priority_support", "Priority support", "- -"),
]
LEVEL_KEYS = [key for key, _, _ in LEVELS]
LEVEL_LABELS = {key: label for key, label, _ in LEVELS}
LEVEL_CODES = {key: code for key, _, code in LEVELS}

NO_FOCUS_AREA = "No focus area: all on track"
TALK_ABOUT_PASS_MARK = "Talk to your instructor about a plan to reach the pass mark."
PARTICIPATION_GOAL = "Contribute in each of the next 2 sessions."
RECORDS_GOAL = "Check with your instructor that this week's work has been recorded."
WORKLOAD_GOAL = "Talk with your instructor about bringing your week under 50 hours."

# Percentage factors: the criterion each reads, and its goal wording.
PERCENT_CRITERIA = {"work_submitted": "homework", "attendance": "attendance", "participation": "participation"}


@dataclass(frozen=True)
class Tally:
    """Term-to-date earned and possible for one criterion, and one week's possible (for goal caps)."""

    earned: float
    possible: float
    weekly_possible: float


@dataclass(frozen=True)
class StudentData:
    """Everything the factors read for one student up to the selected week."""

    weekly_scores: dict[int, float]  # unrounded weekly scores, scored weeks only
    tallies: dict[str, Tally]  # by criterion key
    entry_weeks: frozenset[int]  # weeks in which the student has any entry
    joined_week: int = 1
    hours: float | None = None  # weekly total hours; None when there is no approved baseline


@dataclass(frozen=True)
class Factor:
    key: str
    label: str
    opposite: str
    band: str
    code: str
    value: float | int | None
    unit: str
    depth: Fraction | None  # how far into the needs-support band; None otherwise
    exact: Fraction | None = None  # the unrounded value


@dataclass(frozen=True)
class FocusArea:
    key: str
    label: str
    goal: str


@dataclass(frozen=True)
class Support:
    factors: list[Factor]
    level: str | None
    focus_area: FocusArea | None


def _frac(value) -> Fraction:
    return value if isinstance(value, Fraction) else Fraction(str(value))


def _one_decimal(value: Fraction) -> float:
    return math.floor(value * 10 + Fraction(1, 2)) / 10


def _lower_is_worse(value: Fraction, needs_below: Fraction, could_below: Fraction) -> str:
    if value < needs_below:
        return NEEDS_SUPPORT
    return COULD_HELP if value < could_below else ON_TRACK


def _higher_is_worse(value: Fraction, needs_from, could_from) -> str:
    if value >= needs_from:
        return NEEDS_SUPPORT
    return COULD_HELP if value >= could_from else ON_TRACK


def classify(key: str, value, pass_mark: float = 60) -> str:
    """The band for a factor's value: a percentage, the term score, weeks or hours."""
    v = _frac(value)
    if key in PERCENT_CRITERIA:
        return _lower_is_worse(v, *CUT_POINTS[key])
    if key == "on_track_to_pass":
        pm = _frac(pass_mark)
        return _lower_is_worse(v, pm, pm + PASS_MARK_MARGIN)
    return _higher_is_worse(v, *CUT_POINTS[key])


def falling_weeks(weekly_scores: dict[int, float]) -> int:
    """Consecutive falling weekly scores ending at the latest scored week. Unscored weeks are skipped."""
    scores = [s for _, s in sorted(weekly_scores.items())]
    run = 0
    for prev, now in zip(scores[-2::-1], scores[:0:-1], strict=False):
        if now < prev:
            run += 1
        else:
            break
    return run


def missing_weeks(entry_weeks, class_entry_weeks, joined_week: int, week: int) -> int:
    """Consecutive weeks ending at `week` with no entries for the student. A week before the student
    joined stops the count; a week in which nobody in the class has entries is skipped."""
    run = 0
    for w in range(week, max(joined_week, 1) - 1, -1):
        if w not in class_entry_weeks:
            continue
        if w in entry_weeks:
            break
        run += 1
    return run


def depth(key: str, value, pass_mark: float = 60) -> Fraction:
    """How far into the needs-support band a value sits (0 at the cut point), as an exact fraction."""
    v = _frac(value)
    if key in PERCENT_CRITERIA:
        cut = CUT_POINTS[key][0]
        return (cut - v) / cut
    if key == "on_track_to_pass":
        pm = _frac(pass_mark)
        return (pm - v) / pm
    if key == "steady_progress":
        return (v - 2) / 3
    if key == "records_complete":
        return (v - 1) / 2
    return (v - 60) / 60


def _factor(key: str, band: str, value, unit: str, pass_mark: float) -> Factor:
    label, opposite = LABELS[key]
    shown = None if value is None else (int(value) if unit == "weeks" else _one_decimal(_frac(value)))
    d = depth(key, value, pass_mark) if band == NEEDS_SUPPORT else None
    return Factor(key, label, opposite, band, CODES[band], shown, unit, d, _frac(value))


def not_reported_factor(key: str, unit: str) -> Factor:
    label, opposite = LABELS[key]
    return Factor(key, label, opposite, NOT_REPORTED, CODES[NOT_REPORTED], None, unit, None)


def term_score_of(weekly_scores: dict[int, float]) -> float | None:
    if not weekly_scores:
        return None
    return _one_decimal(_frac(sum(weekly_scores.values())) / len(weekly_scores))


def factors_for(data: StudentData, class_entry_weeks, week: int, pass_mark: float = 60) -> list[Factor]:
    """The seven factors of 9.1 at `week`, in 9.1 order."""
    out: list[Factor] = []
    scored = {w: s for w, s in data.weekly_scores.items() if w <= week}
    for key, _, _ in FACTORS:
        if key == "steady_progress":
            if not scored:
                out.append(not_reported_factor(key, "weeks"))
                continue
            n = falling_weeks(scored)
            out.append(_factor(key, classify(key, n), n, "weeks", pass_mark))
        elif key in PERCENT_CRITERIA:
            t = data.tallies.get(PERCENT_CRITERIA[key])
            if t is None or t.possible <= 0:
                out.append(not_reported_factor(key, "%"))
                continue
            pct = _frac(t.earned) * 100 / _frac(t.possible)
            out.append(_factor(key, classify(key, pct), pct, "%", pass_mark))
        elif key == "on_track_to_pass":
            score = term_score_of(scored)
            if score is None:
                out.append(not_reported_factor(key, "points"))
                continue
            out.append(_factor(key, classify(key, score, pass_mark), score, "points", pass_mark))
        elif key == "records_complete":
            n = missing_weeks(data.entry_weeks, class_entry_weeks, data.joined_week, week)
            out.append(_factor(key, classify(key, n), n, "weeks", pass_mark))
        else:
            if data.hours is None:
                out.append(not_reported_factor(key, "hours"))
                continue
            out.append(_factor(key, classify(key, data.hours), data.hours, "hours", pass_mark))
    return out


def level_of(factors: list[Factor]) -> str:
    """Spec 9.2. `not_reported` factors count in neither column."""
    needs = sum(f.band == NEEDS_SUPPORT for f in factors)
    could = sum(f.band == COULD_HELP for f in factors)
    if needs >= 3:
        return "priority_support"
    if needs == 2:
        return "support_recommended"
    if needs == 1 or could >= 2:
        return "check_in"
    return "on_track"


def pick_focus(factors: list[Factor]) -> Factor | None:
    """The needs-support factor with the greatest depth; equal depths go to the 9.1 order."""
    needing = [f for f in factors if f.band == NEEDS_SUPPORT and f.depth is not None]
    if not needing:
        return None
    return max(needing, key=lambda f: (f.depth, -FACTOR_ORDER.index(f.key)))


MORE_THAN_ONE_CHANGE = "More than one change is needed"


def _move_text(factor: Factor, pass_mark: float) -> str:
    """The change that lifts one factor a band, in words: back to its cut point, or under it."""
    key, label = factor.key, factor.label
    needs = factor.band == NEEDS_SUPPORT
    cut = CUT_POINTS.get(key, (Fraction(0), Fraction(0)))[0 if needs else 1]
    if key in PERCENT_CRITERIA:
        return f"{label} back to {int(cut)}%"
    if key == "on_track_to_pass":
        return f"{label} back to {_g(pass_mark if needs else pass_mark + PASS_MARK_MARGIN)}"
    if key == "steady_progress":
        return f"{label}: fewer than {int(cut)} weeks of falling scores"
    if key == "records_complete":
        return f"{label}: fewer than {int(cut)} missing weeks"
    return f"{label}: a week under {int(cut)} hours"


def move_up(factors: list[Factor], pass_mark: float = 60) -> str | None:
    """Spec 9.2, what would move this up a level: the one factor change that lifts the level most,
    the nearest to its cut point first, then the 9.1 order. None when On track or there is no level."""
    now = LEVEL_KEYS.index(level_of(factors))
    if now == 0:
        return None
    best = None
    for i, f in enumerate(factors):
        if f.band not in (NEEDS_SUPPORT, COULD_HELP):
            continue
        lifted = COULD_HELP if f.band == NEEDS_SUPPORT else ON_TRACK
        after = LEVEL_KEYS.index(level_of([*factors[:i], replace(f, band=lifted), *factors[i + 1:]]))
        if after >= now:
            continue
        key = (after, f.depth if f.depth is not None else Fraction(1), FACTOR_ORDER.index(f.key))
        if best is None or key < best[0]:
            best = (key, f, after)
    if best is None:
        return MORE_THAN_ONE_CHANGE
    return f"{_move_text(best[1], pass_mark)} would move this to {LEVEL_LABELS[LEVEL_KEYS[best[2]]]}"


def _items_needed(earned: Fraction, possible: Fraction, cut_pct: Fraction) -> int:
    """Smallest N so that (earned + N) / (possible + N) reaches the cut point, if every item is done."""
    target = cut_pct / 100
    if target >= 1:
        return 0
    need = (target * possible - earned) / (1 - target)
    return max(0, math.ceil(need))


def average_needed(weekly_scores: dict[int, float], pass_mark: float) -> int:
    """Smallest whole A so that (sum of weekly scores + 2A) / (scored weeks + 2) reaches the pass mark."""
    total = sum(_frac(s) for s in weekly_scores.values())
    need = (_frac(pass_mark) * (len(weekly_scores) + GOAL_WEEKS) - total) / GOAL_WEEKS
    return max(0, math.ceil(need))


def _percent_goal(key: str, tally: Tally) -> str:
    cut = CUT_POINTS[key][0]
    cap = int(GOAL_WEEKS * tally.weekly_possible)
    n = _items_needed(_frac(tally.earned), _frac(tally.possible), cut)
    capped = n > cap
    n = cap if capped else n
    pct = f"{int(cut)}%"
    if key == "work_submitted":
        return (f"Hand in the next {n} homework tasks to move work handed in toward {pct}." if capped
                else f"Hand in the next {n} homework tasks to reach {pct}.")
    if key == "attendance":
        return (f"Attend the next {n} sessions to move attendance toward {pct}." if capped
                else f"Attend the next {n} sessions to bring attendance to {pct}.")
    return PARTICIPATION_GOAL


def goal_for(key: str, data: StudentData, week: int, pass_mark: float = 60) -> str:
    """The goal text for a focus area, from the cut points (spec 9.4 and issue #181 decision 4)."""
    scored = {w: s for w, s in data.weekly_scores.items() if w <= week}
    if key in ("work_submitted", "attendance"):
        return _percent_goal(key, data.tallies[PERCENT_CRITERIA[key]])
    if key == "participation":
        return PARTICIPATION_GOAL
    if key == "on_track_to_pass":
        a = average_needed(scored, pass_mark)
        if a > MAX_AVERAGE_GOAL:
            return TALK_ABOUT_PASS_MARK
        return f"Average {a} or more over the next {GOAL_WEEKS} weeks to pass the {_g(pass_mark)} mark."
    if key == "steady_progress":
        latest = scored[max(scored)]
        return f"Aim to beat last week's score of {_one_decimal(_frac(latest))} this week."
    if key == "records_complete":
        return RECORDS_GOAL
    return WORKLOAD_GOAL


def _g(value) -> str:
    return f"{value:g}"


def evaluate(data: StudentData, class_entry_weeks, week: int, pass_mark: float = 60) -> Support:
    factors = factors_for(data, class_entry_weeks, week, pass_mark)
    focus = pick_focus(factors)
    return Support(
        factors=factors,
        level=level_of(factors),
        focus_area=None if focus is None else FocusArea(focus.key, focus.label,
                                                       goal_for(focus.key, data, week, pass_mark)),
    )


def unreported(result: Support) -> Support:
    """The same factors with no data behind them: nothing is banded, there is no level."""
    return Support([not_reported_factor(f.key, f.unit) for f in result.factors], None, None)


def digest_status(level_now: str | None, level_before: str | None, *, first_week: bool = False) -> str | None:
    """new, still, back_on_track, or None when the student is on track now and was before.
    `level_before` is None in week 1 or when the student joined after last week."""
    above_now = level_now not in (None, "on_track")
    if above_now:
        if first_week or level_before in (None, "on_track"):
            return "new"
        return "still"
    if level_before not in (None, "on_track") and level_now == "on_track":
        return "back_on_track"
    return None


BAND_NAMES = {ON_TRACK: "on track", COULD_HELP: "could help", NEEDS_SUPPORT: "needs support",
              NOT_REPORTED: "not reported"}


def legend() -> list[tuple[str, str, str]]:
    """One plain sentence per factor (spec 9.1): what it measures and how its bands are set."""
    c = {k: (int(a), int(b)) for k, (a, b) in CUT_POINTS.items()}
    pct = lambda k: (f"Needs support below {c[k][0]}%, could help from {c[k][0]}% to {c[k][1] - 1}%, "  # noqa: E731
                     f"on track from {c[k][1]}%.")
    text = {
        "steady_progress": f"Weeks in a row that the weekly score fell. Needs support at {c['steady_progress'][0]} "
                           f"or more, could help at {c['steady_progress'][1]}.",
        "work_submitted": "The share of set homework handed in, term to date. " + pct("work_submitted"),
        "attendance": "The share of sessions attended, term to date. " + pct("attendance"),
        "participation": "The share of participation earned, term to date. " + pct("participation"),
        "on_track_to_pass": "The term-to-date score against the pass mark. Needs support below the pass mark, "
                            f"could help up to {int(PASS_MARK_MARGIN) - 1} points above it, on track from "
                            f"{int(PASS_MARK_MARGIN)} points above.",
        "records_complete": "Recent weeks in a row with no entries for this student. Needs support at "
                            f"{c['records_complete'][0]} or more, could help at {c['records_complete'][1]}.",
        "manageable_workload": "Total hours in the week, from the approved baseline and weekly updates. Needs "
                               f"support at {c['manageable_workload'][0]} hours or more, could help from "
                               f"{c['manageable_workload'][1]} hours.",
    }
    return [(key, label, text[key]) for key, label, _ in FACTORS]


def all_strings() -> list[str]:
    """Every fixed string this module can return, for the wording test."""
    strings = [NO_FOCUS_AREA, TALK_ABOUT_PASS_MARK, PARTICIPATION_GOAL, RECORDS_GOAL, WORKLOAD_GOAL, MORE_THAN_ONE_CHANGE]
    strings += [f"{label} ({opposite})" for _, label, opposite in FACTORS]
    strings += [text for _, _, text in legend()] + list(BAND_NAMES.values())
    strings += [label for _, label, _ in LEVELS] + [code for _, _, code in LEVELS] + list(CODES.values())
    return strings
