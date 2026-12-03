"""Raw score (spec 4.1): a weighted mean of normalised criteria."""

import pytest

from app.scoring import score_student

CRITERIA = [{"key": k, "label": k.title()}
            for k in ("homework", "attendance", "participation", "project", "quizzes")]
WEIGHTS = {"homework": 25, "attendance": 20, "participation": 20, "project": 25, "quizzes": 10}


def _entry(key, earned, possible):
    return {"criterion_key": key, "earned": earned, "possible": possible}


def test_five_criteria_give_the_weighted_mean():
    entries = [
        _entry("homework", 90, 100),       # 90 * 0.25 = 22.5
        _entry("attendance", 8, 10),       # 80 * 0.20 = 16.0
        _entry("participation", 15, 20),   # 75 * 0.20 = 15.0
        _entry("project", 70, 100),        # 70 * 0.25 = 17.5
        _entry("quizzes", 9, 10),          # 90 * 0.10 =  9.0
    ]
    result = score_student(entries=entries, criteria=CRITERIA, weights=WEIGHTS)
    assert result["score"] == pytest.approx(80.0)
    assert result["missingKeys"] == []


def test_missing_criterion_is_excluded_and_weights_rescaled_not_zeroed():
    entries = [
        _entry("homework", 90, 100),
        _entry("attendance", 8, 10),
        _entry("participation", 15, 20),
        _entry("project", 70, 100),
    ]  # no quizzes
    result = score_student(entries=entries, criteria=CRITERIA, weights=WEIGHTS)
    # (22.5 + 16 + 15 + 17.5) over the remaining weight of 90, scaled to 100.
    assert result["score"] == pytest.approx(71 / 0.9)
    assert result["missingKeys"] == ["quizzes"]
    quizzes = next(p for p in result["parts"] if p["key"] == "quizzes")
    assert quizzes["missing"] and quizzes["effectiveWeight"] == 0
    assert sum(p["effectiveWeight"] for p in result["parts"]) == pytest.approx(100)


def test_all_criteria_missing_gives_no_score():
    result = score_student(entries=[], criteria=CRITERIA, weights=WEIGHTS)
    assert result["score"] is None
    assert len(result["missingKeys"]) == 5


def test_criterion_with_zero_possible_is_treated_as_missing():
    entries = [_entry("homework", 50, 100), _entry("attendance", 0, 0)]
    result = score_student(entries=entries, criteria=CRITERIA, weights=WEIGHTS)
    assert "attendance" in result["missingKeys"]
    # Only homework counts, so its 50% is the whole score.
    assert result["score"] == pytest.approx(50.0)
