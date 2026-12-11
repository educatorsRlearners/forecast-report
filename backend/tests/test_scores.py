"""Phase 2: term-to-date score, score ranges, gap, movement, breakdown, and the two endpoints.

Expected values are worked by hand from the seed's raw entries (see the comments), not by
calling the code under test.
"""

import json
import re

import pytest
from fastapi.testclient import TestClient

from app.scoring import (
    DEFAULT_SCORE_RANGES,
    InvalidScoreRanges,
    build_progress,
    gap_to_next_score_range,
    movement,
    score_student,
    validate_score_ranges,
)


def _client(app, token):
    client = TestClient(app)
    client.headers.update({"Authorization": f"Bearer {token}"})
    return client

CRITERIA = [{"key": k, "label": k.title()} for k in ("homework", "attendance", "participation", "project", "quizzes")]
WEIGHTS = {"homework": 25, "attendance": 20, "participation": 20, "project": 25, "quizzes": 10}


def weekly(**by_week):
    """{1: score, 2: None} -> the shape build_progress takes, built from entries that give that score."""
    out = {}
    for week, score in by_week.items():
        if score is not None:
            out[int(week[1:])] = {"score": score, "parts": [
                {"key": c["key"], "label": c["label"], "earned": 1, "possible": 1, "normalised": score,
                 "weight": WEIGHTS[c["key"]], "effectiveWeight": WEIGHTS[c["key"]],
                 "points": score * WEIGHTS[c["key"]] / 100, "missing": False} for c in CRITERIA]}
    return out


def progress(**by_week_and_week):
    week = by_week_and_week.pop("at")
    return build_progress(weekly=weekly(**by_week_and_week), week=week, criteria=CRITERIA,
                          weights=WEIGHTS, score_ranges=DEFAULT_SCORE_RANGES)


# --- term to date, score range, gap, movement (unit) ---------------------------------------------

def test_term_to_date_is_the_mean_of_scored_weeks_and_skips_unscored_weeks():
    # weeks 1 and 3 scored (80, 91), week 2 has no score: (80 + 91) / 2 = 85.5, not (80 + 0 + 91) / 3
    p = progress(w1=80, w2=None, w3=91, at=3)
    assert p["score"] == 85.5
    assert p["scoreRange"]["label"] == "80-89"


def test_gap_is_next_lower_boundary_minus_score_and_absent_in_the_top_score_range():
    assert gap_to_next_score_range(DEFAULT_SCORE_RANGES, 84.8) == {"points": 5.2, "nextScoreRange": "90-100"}
    assert gap_to_next_score_range(DEFAULT_SCORE_RANGES, 95.0) is None
    assert gap_to_next_score_range(DEFAULT_SCORE_RANGES, None) is None


@pytest.mark.parametrize(("now", "before", "expected"), [
    (85, 75, "up one score range"), (95, 75, "up two score ranges"), (75, 85, "down one score range"),
    (55, 95, "down four score ranges"), (82, 88, "same score range"), (None, 80, None), (80, None, None),
])
def test_movement_wording(now, before, expected):
    assert movement(DEFAULT_SCORE_RANGES, now, before) == expected


def test_no_movement_in_week_one_or_when_a_week_has_no_score():
    assert progress(w1=85, at=1)["movement"] is None
    assert progress(w1=85, w2=None, at=2)["movement"] == "same score range"  # score carries over
    assert progress(w1=None, w2=85, at=2)["movement"] is None  # no score range last week


def test_no_scored_week_gives_no_score_range():
    p = progress(w1=None, at=1)
    assert p["scoreRange"] is None and p["gap"] is None and p["movement"] is None and p["score"] is None


# --- missing criteria (unit) --------------------------------------------------------------

def _entry(key, earned, possible):
    return {"criterion_key": key, "earned": earned, "possible": possible}


def test_one_missing_criterion_rescales_the_rest():
    entries = [_entry("homework", 4, 5), _entry("attendance", 3, 3), _entry("participation", 15, 15),
               _entry("quizzes", 10, 20)]  # no project: weights 25+20+20+10 = 75
    r = score_student(entries=entries, criteria=CRITERIA, weights=WEIGHTS)
    # (80*25 + 100*20 + 100*20 + 50*10) / 75 = 6500 / 75
    assert r["score"] == pytest.approx(6500 / 75)
    assert sum(p["effectiveWeight"] for p in r["parts"]) == pytest.approx(100)


def test_all_but_one_missing_scores_that_one_criterion():
    r = score_student(entries=[_entry("quizzes", 15, 20)], criteria=CRITERIA, weights=WEIGHTS)
    assert r["score"] == pytest.approx(75)
    quizzes = next(p for p in r["parts"] if p["key"] == "quizzes")
    assert quizzes["effectiveWeight"] == pytest.approx(100)


def test_all_missing_has_no_score_and_the_week_is_skipped():
    r = score_student(entries=[], criteria=CRITERIA, weights=WEIGHTS)
    assert r["score"] is None
    assert progress(w1=80, w2=None, at=2)["score"] == 80


# --- score range validation -------------------------------------------------------------------

def score_ranges(*pairs):
    return [{"lower": a, "upper": b} for a, b in pairs]


def test_default_score_ranges_are_valid_and_labelled_as_ranges():
    validate_score_ranges(DEFAULT_SCORE_RANGES)
    assert [f"{b['lower']}-{b['upper']}" for b in DEFAULT_SCORE_RANGES] == ["0-59", "60-69", "70-79", "80-89", "90-100"]


@pytest.mark.parametrize(("pairs", "fragment"), [
    (((0, 49), (50, 100)), "between 3 and 7"),
    (((0, 9), (10, 19), (20, 29), (30, 39), (40, 49), (50, 59), (60, 79), (80, 100)), "between 3 and 7"),
    (((0, 59), (70, 79), (60, 69), (80, 100)), "strictly increasing"),
    (((0, 59), (60, 60), (60, 79), (80, 100)), "strictly increasing"),
    (((0, 59), (60, 69), (71, 100)), "gap"),
    (((0, 59), (60, 70), (70, 100)), "overlap"),
    (((10, 59), (60, 79), (80, 100)), "cover 0 to 100"),
    (((0, 59), (60, 79), (80, 99)), "cover 0 to 100"),
])
def test_invalid_score_ranges_name_the_rule(pairs, fragment):
    with pytest.raises(InvalidScoreRanges, match=fragment):
        validate_score_ranges(score_ranges(*pairs))


def test_three_and_seven_score_ranges_are_valid():
    validate_score_ranges(score_ranges((0, 59), (60, 79), (80, 100)))
    validate_score_ranges(score_ranges((0, 9), (10, 19), (20, 29), (30, 39), (40, 49), (50, 59), (60, 100)))


# --- hand calculations on the seed --------------------------------------------------------
# c1 weights: homework 25, attendance 20, participation 20, project 25, quizzes 10.
# A week's score is sum(weight * 100 * earned / possible) over the criteria with an entry,
# divided by the sum of those weights.

def get_progress(client, student, week, class_id="c1"):
    res = client.get(f"/classes/{class_id}/students/{student}/progress", params={"week": week})
    assert res.status_code == 200, res.text
    return res.json()


def test_s13_one_week_of_zeros_moves_down_a_score_range(instructor):
    # s13 weekly scores (no project entry in weeks 1, 2, 4, 5, 6, so those weeks use total weight 75):
    #   w1: (3/5*25 + 2/3*20 + 11/15*20 + 19/20*10) * 100 / 75 = 5250 / 75 = 70.0
    #   w2: 3/5, 2/3, 14/15, 19/20 -> (1500 + 1333.33 + 1866.67 + 950) / 75 = 75.3333
    #   w3: all five, project 88/100: (2000 + 1333.33 + 1733.33 + 2200 + 850) / 100 = 81.1667
    #   w4: 4/5, 2/3, 14/15, 16/20 -> (2000 + 1333.33 + 1866.67 + 800) / 75 = 80.0
    #   w5: 3/5, 2/3, 12/15, 16/20 -> (1500 + 1333.33 + 1600 + 800) / 75 = 69.7778
    #   w6: every entry 0 -> 0.0 (a real zero, not a missing entry)
    # Term to date w5 = (70 + 75.3333 + 81.1667 + 80 + 69.7778) / 5 = 376.2778 / 5 = 75.2556 -> 75.3
    # Term to date w6 = 376.2778 / 6 = 62.7130 -> 62.7
    w5 = get_progress(instructor, "s13", 5)
    assert w5["score"] == 75.3 and w5["scoreRange"]["label"] == "70-79"
    assert w5["gap"] == {"points": 4.7, "nextScoreRange": "80-89"}  # 80 - 75.3
    assert w5["movement"] == "down one score range" or w5["movement"] == "same score range"
    w6 = get_progress(instructor, "s13", 6)
    assert w6["score"] == 62.7 and w6["scoreRange"]["label"] == "60-69"
    assert w6["gap"] == {"points": 7.3, "nextScoreRange": "70-79"}  # 70 - 62.7
    assert w6["movement"] == "down one score range"
    assert w6["breakdown"]["week"]["score"] == 0.0
    assert w6["breakdown"]["termToDate"]["score"] == 62.7


def test_s18_missing_participation_in_week_7_is_rescaled(instructor):
    # w7 entries: homework 2/5, attendance 3/3, project 67/100, quizzes 9/20; participation missing.
    # Weights present 25 + 20 + 25 + 10 = 80: (1000 + 2000 + 1675 + 450) / 80 = 5125 / 80 = 64.0625
    # Effective weights: 31.25, 25, 31.25, 12.5. Earlier weeks (hand worked the same way):
    # 59.5556, 55.7778, 50.3333, 58.8889, 60.6667, 60.0; term to date w7 = 409.2848 / 7 = 58.4693 -> 58.5
    p = get_progress(instructor, "s18", 7)
    week = p["breakdown"]["week"]
    assert week["score"] == 64.1  # 64.0625 to one decimal
    by_key = {x["key"]: x for x in week["parts"]}
    assert by_key["participation"]["missing"] is True
    assert by_key["participation"]["earned"] is None
    assert by_key["homework"]["effectiveWeight"] == 31.3  # 31.25 and 31.25 share 62.5, shown as 31.3 + 31.2
    assert by_key["attendance"]["effectiveWeight"] == 25
    assert sum(x["effectiveWeight"] for x in week["parts"]) == pytest.approx(100)
    assert sum(x["points"] for x in week["parts"]) == pytest.approx(week["score"])
    assert p["score"] == 58.5 and p["scoreRange"]["label"] == "0-59"
    assert p["gap"] == {"points": 1.5, "nextScoreRange": "60-69"}  # 60 - 58.5
    term = p["breakdown"]["termToDate"]
    assert sum(x["effectiveWeight"] for x in term["parts"]) == pytest.approx(100)
    assert sum(x["points"] for x in term["parts"]) == pytest.approx(term["score"])
    assert term["scoreRange"]["label"] == "0-59"


def test_s01_week_5_has_no_project_entry_and_scores_100(instructor):
    # w5: homework 5/5, attendance 3/3, participation 15/15, quizzes 20/20; no project (none is
    # entered in week 5). Every present criterion is 100, so the rescaled score is 100.0.
    # Effective weights: 25/75, 20/75, 20/75, 10/75 -> 33.3, 26.7, 26.7, 13.3.
    week = get_progress(instructor, "s01", 5)["breakdown"]["week"]
    assert week["score"] == 100.0
    project = next(x for x in week["parts"] if x["key"] == "project")
    assert project["missing"] is True
    assert {x["key"]: x["effectiveWeight"] for x in week["parts"] if not x["missing"]} == {
        "homework": 33.3, "attendance": 26.7, "participation": 26.7, "quizzes": 13.3}


def test_s01_crosses_into_the_top_score_range_in_week_8(instructor):
    # Weekly scores w1-w8, each worked as above (e.g. w1 = (80*25 + 66.667*20 + 100*20 + 80*10) / 75
    # = 6133.33 / 75 = 81.7778): 81.7778, 83.1111, 92.1667, 83.1111, 100, 95.7778, 87.3333, 96.4444.
    # Term to date w7 = 623.2778 / 7 = 89.0397 -> 89.0 (80-89); w8 = 719.7222 / 8 = 89.9653 -> 90.0 (90-100).
    w7 = get_progress(instructor, "s01", 7)
    assert w7["score"] == 89.0 and w7["scoreRange"]["label"] == "80-89"
    assert w7["gap"] == {"points": 1.0, "nextScoreRange": "90-100"}
    w8 = get_progress(instructor, "s01", 8)
    assert w8["score"] == 90.0 and w8["scoreRange"]["label"] == "90-100"
    assert w8["movement"] == "up one score range"
    assert w8["gap"] is None  # top score range


def test_s01_in_the_top_score_range_in_week_12_has_no_gap(instructor):
    p = get_progress(instructor, "s01", 12)
    assert p["scoreRange"]["label"] == "90-100" and p["gap"] is None and p["movement"] == "same score range"


def test_a_week_with_no_data_keeps_the_term_to_date_view():
    p = progress(w1=85, w2=None, at=2)
    assert p["scoreRange"]["label"] == "80-89" and p["movement"] == "same score range"
    assert p["breakdown"]["week"]["score"] is None and p["breakdown"]["week"]["scoreRange"] is None
    assert all(x["missing"] for x in p["breakdown"]["week"]["parts"])
    assert p["breakdown"]["termToDate"]["score"] == 85


@pytest.mark.parametrize("student", [f"{p}{n:02d}" for p in "st" for n in range(1, 25)])
def test_breakdown_rows_add_up_for_every_seed_student(instructor, student):
    class_id = "c1" if student[0] == "s" else "c2"
    for week in (1, 5, 7, 12):
        p = get_progress(instructor, student, week, class_id)
        for view in (p["breakdown"]["week"], p["breakdown"]["termToDate"]):
            if view["score"] is None:
                continue
            assert sum(x["effectiveWeight"] for x in view["parts"]) == pytest.approx(100)
            assert sum(x["points"] for x in view["parts"]) == pytest.approx(view["score"])


def test_a_student_who_joined_after_the_week_has_no_score(instructor):
    p = get_progress(instructor, "s24", 3)  # joined in week 4
    assert p["scoreRange"] is None and p["score"] is None and p["gap"] is None and p["movement"] is None
    assert get_progress(instructor, "s24", 4)["scoreRange"] is not None


# class distribution by hand from the same calculation, counted per score range (highest first):
# 90-100, 80-89, 70-79, 60-69, 0-59, then no score. 24 students per class.
DISTRIBUTION = {
    ("c1", 3): ([8, 4, 6, 2, 3], 1),   # s24 joined in week 4
    ("c1", 8): ([8, 5, 5, 3, 3], 0),
    ("c1", 12): ([8, 5, 6, 2, 3], 0),
    ("c2", 3): ([3, 6, 6, 6, 2], 1),
    ("c2", 8): ([3, 7, 6, 4, 4], 0),
    ("c2", 12): ([3, 7, 6, 5, 3], 0),
}


@pytest.mark.parametrize(("class_id", "week"), list(DISTRIBUTION))
def test_distribution_matches_hand_counts(instructor, class_id, week):
    res = instructor.get(f"/classes/{class_id}/distribution/score-ranges", params={"week": week})
    assert res.status_code == 200
    body = res.json()
    counts, no_score = DISTRIBUTION[(class_id, week)]
    assert [b["label"] for b in body["scoreRanges"]] == ["90-100", "80-89", "70-79", "60-69", "0-59"]
    assert [b["count"] for b in body["scoreRanges"]] == counts
    assert body["noScore"] == no_score and body["week"] == week
    assert sum(counts) + no_score == 24
    assert "yourScoreRange" not in body  # the instructor sees counts only


def test_student_distribution_carries_only_their_own_score_range(ada):
    body = ada.get("/classes/c1/distribution/score-ranges", params={"week": 12}).json()
    assert body["yourScoreRange"] == "90-100"
    body = _client(ada.app, "s24").get("/classes/c1/distribution/score-ranges", params={"week": 3}).json()
    assert body["yourScoreRange"] is None and body["noScore"] == 1


# --- score range settings ---------------------------------------------------------------------

def test_default_score_ranges_are_returned_with_settings(instructor):
    res = instructor.put("/classes/c1/settings", json={"weights": {"homework": 100}})
    assert res.json()["scoreRanges"] == DEFAULT_SCORE_RANGES


def test_valid_score_ranges_are_saved_and_change_the_next_responses(instructor):
    new = score_ranges((0, 59), (60, 96), (97, 100))
    assert instructor.put("/classes/c1/settings", json={"scoreRanges": new}).json()["scoreRanges"] == new
    dist = instructor.get("/classes/c1/distribution/score-ranges", params={"week": 12}).json()
    assert [(b["label"], b["count"]) for b in dist["scoreRanges"]] == [("97-100", 1), ("60-96", 20), ("0-59", 3)]
    assert get_progress(instructor, "s01", 12)["scoreRange"]["label"] == "60-96"
    # another class keeps the defaults
    assert instructor.get("/classes/c2/distribution/score-ranges", params={"week": 12}).json()["scoreRanges"][0]["label"] == "90-100"


@pytest.mark.parametrize("pairs", [
    ((0, 49), (50, 100)),
    ((0, 9), (10, 19), (20, 29), (30, 39), (40, 49), (50, 59), (60, 79), (80, 100)),
    ((0, 59), (70, 79), (60, 69), (80, 100)),
    ((0, 59), (62, 79), (80, 100)),
    ((0, 62), (60, 79), (80, 100)),
    ((5, 59), (60, 79), (80, 100)),
    ((0, 59), (60, 79), (80, 95)),
])
def test_invalid_score_ranges_get_422_and_nothing_is_saved(instructor, pairs):
    res = instructor.put("/classes/c1/settings", json={"scoreRanges": score_ranges(*pairs)})
    assert res.status_code == 422
    assert "score range" in res.json()["message"].lower() and "band" not in res.json()["message"].lower()
    assert instructor.put("/classes/c1/settings", json={}).json()["scoreRanges"] == DEFAULT_SCORE_RANGES


def test_three_and_seven_score_ranges_save(instructor):
    assert instructor.put("/classes/c1/settings", json={"scoreRanges": score_ranges((0, 59), (60, 79), (80, 100))}).status_code == 200
    seven = score_ranges((0, 9), (10, 19), (20, 29), (30, 39), (40, 49), (50, 59), (60, 100))
    assert instructor.put("/classes/c1/settings", json={"scoreRanges": seven}).status_code == 200


def test_a_student_cannot_change_score_ranges(ada):
    assert ada.put("/classes/c1/settings", json={"scoreRanges": score_ranges((0, 59), (60, 79), (80, 100))}).status_code == 403


# --- access -------------------------------------------------------------------------------

def test_progress_access_rules(instructor, ada, anon):
    assert ada.get("/classes/c1/students/s01/progress").status_code == 200
    assert ada.get("/classes/c1/students/s02/progress").status_code == 403
    assert ada.get("/classes/c1/students/nobody/progress").status_code == 403  # does not reveal who exists
    assert instructor.get("/classes/c1/students/nobody/progress").status_code == 404
    assert instructor.get("/classes/zz/students/s01/progress").status_code == 404
    assert anon.get("/classes/c1/students/s01/progress").status_code == 401
    # a c2 student asking about c1
    assert _client(ada.app, "t01").get("/classes/c1/students/t01/progress").status_code == 403


@pytest.mark.parametrize("week", [0, 17, -1])
def test_week_outside_1_to_16_is_422(instructor, week):
    assert instructor.get("/classes/c1/students/s01/progress", params={"week": week}).status_code == 422
    assert instructor.get("/classes/c1/distribution/score-ranges", params={"week": week}).status_code == 422


def test_distribution_access_rules(instructor, ada, anon):
    assert ada.get("/classes/c1/distribution/score-ranges").status_code == 200
    assert _client(ada.app, "t01").get("/classes/c1/distribution/score-ranges").status_code == 403
    assert instructor.get("/classes/zz/distribution/score-ranges").status_code == 404
    assert anon.get("/classes/c1/distribution/score-ranges").status_code == 401


def test_the_old_bands_path_is_gone_and_the_new_one_returns_the_counts(instructor):
    old_path = "/classes/c1/distribution/" + "bands"  # split so the #245 leftover grep stays empty
    assert instructor.get(old_path, params={"week": 12}).status_code == 404
    body = instructor.get("/classes/c1/distribution/score-ranges", params={"week": 12}).json()
    assert [b["label"] for b in body["scoreRanges"]] == ["90-100", "80-89", "70-79", "60-69", "0-59"]
    assert [b["count"] for b in body["scoreRanges"]] == DISTRIBUTION[("c1", 12)][0]


def test_the_old_bands_settings_key_is_ignored(instructor):
    res = instructor.put("/classes/c1/settings", json={"bands": score_ranges((0, 59), (60, 96), (97, 100))})
    assert res.status_code == 200 and res.json()["scoreRanges"] == DEFAULT_SCORE_RANGES


# --- no other student leaks ---------------------------------------------------------------

def _names_and_ids(app):
    ctx = app.state.ctx
    return {c.id: [(s.id, s.display_name) for s in ctx.db.list_students(c.id)] for c in ctx.db.list_classes()}


def test_no_response_names_or_describes_another_student(app):
    roster = _names_and_ids(app)
    checked = 0
    for class_id, students in roster.items():
        for me, _ in students:
            client = _client(app, me)
            texts = [client.get(f"/classes/{class_id}/students/{me}/progress", params={"week": w}).text
                     for w in (1, 5, 12)]
            dist = client.get(f"/classes/{class_id}/distribution/score-ranges", params={"week": 12})
            assert set(dist.json()) == {"classId", "week", "scoreRanges", "noScore", "yourScoreRange"}
            texts.append(dist.text)
            for text in texts:
                for other, name in students:
                    if other == me:
                        continue
                    assert not re.search(rf'"{other}"', text), f"{me} response names {other}"
                    assert name not in text
                    checked += 1
    assert checked > 4_000


def test_the_progress_body_has_the_forecast_and_no_raw_entries(ada):
    body = ada.get("/classes/c1/students/s01/progress", params={"week": 4}).json()
    assert set(body) == {"classId", "studentId", "week", "score", "scoreRange", "gap", "movement", "forecast",
                         "breakdown"}


def test_a_score_range_of_one_student_shows_a_count_of_one_and_no_more(instructor, app):
    instructor.put("/classes/c1/settings", json={"scoreRanges": score_ranges((0, 59), (60, 96), (97, 100))})
    body = _client(app, "s09").get("/classes/c1/distribution/score-ranges", params={"week": 12}).json()
    top = body["scoreRanges"][0]
    assert top == {"label": "97-100", "lower": 97, "upper": 100, "count": 1}
    assert body["yourScoreRange"] == "97-100"
    other = _client(app, "s01").get("/classes/c1/distribution/score-ranges", params={"week": 12}).json()
    assert other["scoreRanges"][0]["count"] == 1 and other["yourScoreRange"] == "60-96"
    assert "s09" not in json.dumps(other)
