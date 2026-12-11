"""Pure scoring logic. No I/O.

Operates on plain dicts (as stored) so both the service layer and tests use it.
Field names follow the frontend normalised model: entries carry
``criterion_key``, baselines carry ``work_hours``/``childcare_hours``/
``eldercare_hours`` + ``status``/``effective_from_week``, weekly updates carry
``week_number`` + hour fields + ``reversed_at``.
"""

from __future__ import annotations

import math
from itertools import pairwise

ZERO_HOURS: dict[str, float] = {"work": 0, "childcare": 0, "eldercare": 0}


def _get(obj, key, default=None):
    if obj is None:
        return default
    if isinstance(obj, dict):
        return obj.get(key, default)
    return getattr(obj, key, default)


def normalise(earned, possible):
    if possible is None or possible <= 0:
        return None
    if earned is None:
        return None
    return (100 * earned) / possible


def aggregate(entries) -> dict:
    out: dict[str, dict] = {}
    for e in entries:
        earned = _get(e, "earned")
        possible = _get(e, "possible")
        if earned is None or possible is None:
            continue
        key = _get(e, "criterion_key", _get(e, "criterion_id")) or ""
        slot = out.get(key)
        if slot is None:
            slot = out[key] = {"earned": 0, "possible": 0}
        slot["earned"] += earned
        slot["possible"] += possible
    return out


def score_student(*, entries, criteria, weights) -> dict:
    """Weighted raw score; missing criteria excluded + rescaled (never zero)."""
    agg = aggregate(entries)

    def present(c) -> bool:
        key = _get(c, "key")
        a = agg.get(key)
        return bool(a and a["possible"] > 0 and (weights.get(key, 0) or 0) > 0)

    present_keys = {_get(c, "key") for c in criteria if present(c)}
    weight_sum = sum(weights.get(k, 0) or 0 for k in present_keys)

    parts = []
    for c in criteria:
        key = _get(c, "key")
        label = _get(c, "label", key)
        a = agg.get(key)
        weight = weights.get(key, 0) or 0
        missing = not (a and a["possible"] > 0)
        if missing:
            normalised = None
            earned = None
            possible = None
        else:
            assert a is not None
            normalised = normalise(a["earned"], a["possible"])
            earned = a["earned"]
            possible = a["possible"]
        effective = 0 if missing or weight_sum == 0 else (weight / weight_sum) * 100
        parts.append(
            {
                "key": key,
                "label": label,
                "earned": earned,
                "possible": possible,
                "normalised": normalised,
                "weight": weight,
                "effectiveWeight": effective,
                "points": 0 if missing or normalised is None else (normalised * effective) / 100,
                "missing": missing,
            }
        )
    score = sum(p["points"] for p in parts)
    return {
        "score": None if weight_sum == 0 else score,
        "parts": parts,
        "missingKeys": [p["key"] for p in parts if p["missing"] and p["weight"] > 0],
    }


def resolve_hours(*, baseline, weekly_updates=None, week_number: int) -> dict:
    """Which hours apply in a given week. """
    updates = weekly_updates or []
    approved = baseline is not None and _get(baseline, "status") == "approved"
    if not approved:
        source = _get(baseline, "status", None) if baseline else "none"
        return {"hours": dict(ZERO_HOURS), "source": source or "none"}
    update = next(
        (
            u
            for u in updates
            if _get(u, "week_number") == week_number and not _get(u, "reversed_at")
        ),
        None,
    )
    if update is not None:
        return {
            "hours": {
                "work": _get(update, "work_hours", 0) or 0,
                "childcare": _get(update, "childcare_hours", 0) or 0,
                "eldercare": _get(update, "eldercare_hours", 0) or 0,
            },
            "source": "weekly",
        }
    effective_from = _get(baseline, "effective_from_week", 1) or 1
    if week_number >= effective_from:
        return {
            "hours": {
                "work": _get(baseline, "work_hours", 0) or 0,
                "childcare": _get(baseline, "childcare_hours", 0) or 0,
                "eldercare": _get(baseline, "eldercare_hours", 0) or 0,
            },
            "source": "baseline",
        }
    return {"hours": dict(ZERO_HOURS), "source": "before-effective"}


def mean(values) -> float | None:
    nums = [v for v in values if v is not None]
    if not nums:
        return None
    return sum(nums) / len(nums)


def normalise_weights(weights: dict) -> dict:
    keys = list(weights.keys())
    total = sum(weights.get(k, 0) or 0 for k in keys)
    if total == 0:
        return {k: 0 for k in keys}
    return {k: ((weights.get(k, 0) or 0) * 100) / total for k in keys}


def round1(value: float | None):
    if value is None:
        return None
    return math.floor(value * 10 + 0.5) / 10


# ---------------------------------------------------------------------------
# Score ranges, term-to-date score, gap and movement (spec 4.2 and 4.3)
# ---------------------------------------------------------------------------

DEFAULT_SCORE_RANGES: list[dict] = [
    {"lower": 0, "upper": 59},
    {"lower": 60, "upper": 69},
    {"lower": 70, "upper": 79},
    {"lower": 80, "upper": 89},
    {"lower": 90, "upper": 100},
]
MIN_SCORE_RANGES = 3
MAX_SCORE_RANGES = 7
_COUNT_WORDS = {1: "one", 2: "two", 3: "three", 4: "four", 5: "five", 6: "six", 7: "seven"}


class InvalidScoreRanges(ValueError):
    """The message names the rule that was broken."""


def validate_score_ranges(score_ranges: list[dict]) -> list[dict]:
    """Return the score ranges as plain {lower, upper} ints, or raise InvalidScoreRanges."""
    if not MIN_SCORE_RANGES <= len(score_ranges) <= MAX_SCORE_RANGES:
        raise InvalidScoreRanges(
            f"Use between {MIN_SCORE_RANGES} and {MAX_SCORE_RANGES} score ranges (got {len(score_ranges)}).")
    out = [{"lower": b["lower"], "upper": b["upper"]} for b in score_ranges]
    for i, b in enumerate(out):
        if b["lower"] > b["upper"] or (i > 0 and b["lower"] <= out[i - 1]["lower"]):
            raise InvalidScoreRanges("Score ranges must be strictly increasing, lowest first, and each score "
                                     "range's lower boundary must not be above its upper boundary.")
    for prev, score_range in pairwise(out):
        if score_range["lower"] > prev["upper"] + 1:
            raise InvalidScoreRanges(f"There is a gap between {prev['upper']} and {score_range['lower']}: "
                                     "each score range must start one point above the one before it.")
        if score_range["lower"] <= prev["upper"]:
            raise InvalidScoreRanges(f"The score ranges overlap at {score_range['lower']}: "
                                     "each score range must start one point above the one before it.")
    if out[0]["lower"] != 0 or out[-1]["upper"] != 100:
        raise InvalidScoreRanges(
            "The score ranges must cover 0 to 100: the lowest starts at 0 and the highest ends at 100.")
    return out


def pass_mark(score_ranges: list[dict]) -> int:
    """Lower boundary of the lowest passing score range (the second one): 60 by default. Spec 4.2."""
    return score_ranges[1]["lower"]


def score_range_label(score_range: dict) -> str:
    return f"{score_range['lower']}-{score_range['upper']}"


def score_range_index(score_ranges: list[dict], score: float | None) -> int | None:
    """Position of the score range holding the score (already rounded to one decimal)."""
    if score is None:
        return None
    index = 0
    for i, b in enumerate(score_ranges):
        if score >= b["lower"]:
            index = i
    return index


def score_range_view(score_ranges: list[dict], score: float | None) -> dict | None:
    i = score_range_index(score_ranges, score)
    if i is None:
        return None
    score_range = score_ranges[i]
    return {"label": score_range_label(score_range), "lower": score_range["lower"], "upper": score_range["upper"]}


def term_to_date_score(weekly: dict[int, dict], up_to_week: int) -> float | None:
    """Mean of the weekly scores for weeks 1..N that have one; unscored weeks are skipped."""
    return round1(mean(r["score"] for w, r in weekly.items() if w <= up_to_week))


def gap_to_next_score_range(score_ranges: list[dict], score: float | None) -> dict | None:
    i = score_range_index(score_ranges, score)
    if i is None or score is None or i >= len(score_ranges) - 1:
        return None
    nxt = score_ranges[i + 1]
    return {"points": round1(nxt["lower"] - score), "nextScoreRange": score_range_label(nxt)}


def movement(score_ranges: list[dict], now: float | None, before: float | None) -> str | None:
    a, b = score_range_index(score_ranges, now), score_range_index(score_ranges, before)
    if a is None or b is None:
        return None
    if a == b:
        return "same score range"
    n = abs(a - b)
    word = _COUNT_WORDS.get(n, str(n))
    return f"{'up' if a > b else 'down'} {word} {'score range' if n == 1 else 'score ranges'}"


def _tenths(values: list[float], total: float) -> list[float]:
    """Round to one decimal so that the rounded values add up to `total` rounded to one decimal
    (largest remainder), keeping the breakdown rows consistent with the score shown above them."""
    target = math.floor(total * 10 + 0.5)
    scaled = [v * 10 for v in values]
    floors = [math.floor(v + 1e-9) for v in scaled]
    short = target - sum(floors)
    order = sorted(range(len(values)), key=lambda i: (-(scaled[i] - floors[i]), i))
    for i in order[: max(short, 0)]:
        floors[i] += 1
    return [f / 10 for f in floors]


def _breakdown(exact: float | None, parts: list[dict], score_ranges: list[dict]) -> dict:
    """`parts` carry exact `points` and `effectiveWeight`; the output rounds them to add up."""
    score = round1(exact)
    if exact is not None:
        points = _tenths([p["points"] for p in parts], exact)
        weights = _tenths([p["effectiveWeight"] for p in parts], 100)
    else:
        points = [0.0] * len(parts)
        weights = [0.0] * len(parts)
    shown = [{**p, "points": pt, "effectiveWeight": w} for p, pt, w in zip(parts, points, weights, strict=True)]
    return {"score": score, "scoreRange": score_range_view(score_ranges, score), "parts": shown}


def _part(p: dict, *, points: float, earned, possible, effective: float, missing: bool) -> dict:
    return {"key": p["key"], "label": p["label"], "earned": earned, "possible": possible,
            "weight": p["weight"], "effectiveWeight": effective, "points": points, "missing": missing}


def week_breakdown(result: dict | None, criteria: list, weights: dict, score_ranges: list[dict]) -> dict:
    """Breakdown of one week. `result` is score_student's output, or None when the week has no entries."""
    if result is None:
        result = score_student(entries=[], criteria=criteria, weights=weights)
    parts = [_part(p, points=p["points"], earned=p["earned"], possible=p["possible"],
                   effective=p["effectiveWeight"], missing=p["missing"]) for p in result["parts"]]
    return _breakdown(result["score"], parts, score_ranges)


def term_breakdown(weekly: dict[int, dict], up_to_week: int, criteria: list, weights: dict,
                   score_ranges: list[dict]) -> dict:
    """Breakdown of the term-to-date score. Each part is the mean, over the scored weeks, of that
    criterion's points in the week, so the parts add up to the mean of the weekly scores."""
    scored = [r for w, r in sorted(weekly.items()) if w <= up_to_week and r["score"] is not None]
    parts = []
    n = len(scored)
    for c in criteria:
        key = _get(c, "key")
        label = _get(c, "label", key)
        rows = [p for r in scored for p in r["parts"] if p["key"] == key]
        present = [p for p in rows if not p["missing"]]
        parts.append(_part(
            {"key": key, "label": label, "weight": weights.get(key, 0) or 0},
            points=sum(p["points"] for p in rows) / n if n else 0,
            earned=sum(p["earned"] for p in present) if present else None,
            possible=sum(p["possible"] for p in present) if present else None,
            effective=sum(p["effectiveWeight"] for p in rows) / n if n else 0,
            missing=not present))
    return _breakdown(mean(r["score"] for r in scored), parts, score_ranges)


def build_progress(*, weekly: dict[int, dict], week: int, criteria: list, weights: dict,
                   score_ranges: list[dict]) -> dict:
    """Everything My progress shows for one student and week. `weekly` maps week number to
    score_student's output for the weeks that have entries."""
    score = term_to_date_score(weekly, week)
    before = term_to_date_score(weekly, week - 1) if week > 1 else None
    return {
        "week": week,
        "score": score,
        "scoreRange": score_range_view(score_ranges, score),
        "gap": gap_to_next_score_range(score_ranges, score),
        "movement": movement(score_ranges, score, before) if week > 1 else None,
        "breakdown": {
            "week": week_breakdown(weekly.get(week), criteria, weights, score_ranges),
            "termToDate": term_breakdown(weekly, week, criteria, weights, score_ranges),
        },
    }
