"""Pure scoring logic ported from frontend/services/scoring.js. No I/O.

Operates on plain dicts (as stored) so both the service layer and tests use it.
Field names follow the frontend normalised model: entries carry
``criterion_key``, baselines carry ``work_hours``/``childcare_hours``/
``eldercare_hours`` + ``status``/``effective_from_week``, weekly updates carry
``week_number`` + hour fields + ``reversed_at``.
"""

from __future__ import annotations

import math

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
    """Which hours apply in a given week. Mirrors scoring.js resolveHours."""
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
