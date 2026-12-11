"""End-of-term score range forecast (spec 4.4). Pure functions, no I/O.

Conventions the spec leaves open (issue #128):
- Inputs are the unrounded weekly scores for weeks 1..N that have a score; unscored weeks are skipped.
- The fit uses the last 6 scored weeks, ordinary least squares, x = week number. A slope outside
  +-5 is clamped to +-5 and the line is re-anchored through the window's mean point.
- Each week N+1..16 is projected from the line, clipped to 0-100. Remaining weeks = 16 - N.
- Projected end-of-term score = (sum of actual scores + sum of projected scores) / (scored + remaining).
- SD is the population standard deviation of all weekly scores so far. Margin = max(3, SD * remaining / 16).
- Interval = [projected - margin, projected + margin] clipped to 0-100, not rounded before the score range lookup.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Protocol

from app.scoring import score_range_index

TERM_WEEKS = 16
MIN_SCORED_WEEKS = 3
FIT_WINDOW = 6
MAX_SLOPE = 5.0
MIN_MARGIN = 3.0


@dataclass(frozen=True)
class Forecast:
    """`low_score_range` and `high_score_range` index the class's score ranges; both are None
    when unavailable.
    The numbers are internal: they never leave the service."""

    low_score_range: int | None = None
    high_score_range: int | None = None
    projected: float | None = None
    slope: float | None = None
    margin: float | None = None
    lower: float | None = None
    upper: float | None = None

    @property
    def available(self) -> bool:
        return self.low_score_range is not None and self.high_score_range is not None


class Forecaster(Protocol):
    def forecast(self, weekly_scores: dict[int, float], week: int, score_ranges: list[dict]) -> Forecast:
        """`weekly_scores` maps week number to the unrounded score for scored weeks up to `week`."""
        ...


def _clip(value: float) -> float:
    return min(100.0, max(0.0, value))


def _fit_slope(points: list[tuple[int, float]]) -> tuple[float, float, float]:
    """Return (slope, mean x, mean y) of the OLS line through the points, slope clamped to +-MAX_SLOPE."""
    n = len(points)
    mx = sum(x for x, _ in points) / n
    my = sum(y for _, y in points) / n
    sxx = sum((x - mx) ** 2 for x, _ in points)
    slope = 0.0 if sxx == 0 else sum((x - mx) * (y - my) for x, y in points) / sxx
    return max(-MAX_SLOPE, min(MAX_SLOPE, slope)), mx, my


class SimpleProjection:
    """Version 1: straight-line projection with a margin from the spread of the scores."""

    def forecast(self, weekly_scores: dict[int, float], week: int, score_ranges: list[dict]) -> Forecast:
        scored = sorted((w, s) for w, s in weekly_scores.items() if w <= week)
        if len(scored) < MIN_SCORED_WEEKS:
            return Forecast()
        slope, mx, my = _fit_slope(scored[-FIT_WINDOW:])
        remaining = max(TERM_WEEKS - week, 0)
        scores = [s for _, s in scored]
        projected_weeks = [_clip(my + slope * (w - mx)) for w in range(week + 1, TERM_WEEKS + 1)]
        projected = (sum(scores) + sum(projected_weeks)) / (len(scores) + remaining)
        mean = sum(scores) / len(scores)
        sd = math.sqrt(sum((s - mean) ** 2 for s in scores) / len(scores))
        margin = max(MIN_MARGIN, sd * remaining / TERM_WEEKS)
        lower, upper = _clip(projected - margin), _clip(projected + margin)
        return Forecast(low_score_range=score_range_index(score_ranges, lower),
                        high_score_range=score_range_index(score_ranges, upper),
                        projected=projected, slope=slope, margin=margin, lower=lower, upper=upper)
