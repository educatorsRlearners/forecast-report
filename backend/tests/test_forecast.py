"""Forecast tests (spec 4.4, issue #128). Default score ranges 90/80/70/60 unless stated.

Conventions: x = week number; OLS over the last 6 scored weeks; slope clamped to +-5 and re-anchored at
the window mean; projected weeks clipped to 0-100; projected = (sum actual + sum projected) /
(scored + remaining); SD is the population SD of all scores so far; margin = max(3, SD * remaining / 16);
interval clipped to 0-100 and not rounded before the score range lookup.
"""

import json
import re

import pytest

import app.service as service
from app.forecast import Forecast, SimpleProjection
from app.scoring import DEFAULT_SCORE_RANGES
from app.service import FORECAST_CAPTION, forecast_view
from conftest import _client

SCORE_RANGES = DEFAULT_SCORE_RANGES


def run(scores, week=None, score_ranges=SCORE_RANGES):
    d = scores if isinstance(scores, dict) else {i + 1: v for i, v in enumerate(scores)}
    return SimpleProjection().forecast(d, week or max(d), score_ranges)


def view(scores, week=None, score_ranges=SCORE_RANGES):
    d = scores if isinstance(scores, dict) else {i + 1: v for i, v in enumerate(scores)}
    weekly = {w: {"score": s} for w, s in d.items()}
    return forecast_view(weekly, week or max(d), score_ranges, {"label": "x"})


def test_flat_one_score_range():
    # Slope 0, projected 85, SD 0, margin 3, interval [82, 88].
    f = run([85] * 6)
    assert (f.slope, f.projected, f.margin, f.lower, f.upper) == (0, 85, 3, 82, 88)
    assert view([85] * 6)["label"] == "80-89 likely"


def test_rising_one_score_range_after_the_projection_reaches_the_top():
    # Weeks 1-6 = 80..90. Slope 2 through (3.5, 85): week 7 = 85 + 2 * 3.5 = 92, then 94, 96, 98, 100;
    # weeks 12-16 clip to 100. Projected = (510 + 480 + 500) / 16 = 93.125. SD 3.416, margin
    # max(3, 3.416 * 10 / 16 = 2.135) = 3, interval [90.125, 96.125]: only the top score range.
    # (The issue's hand calculation used 91..99 for weeks 7-11, which is one point low per week.)
    f = run([80, 82, 84, 86, 88, 90])
    assert f.slope == pytest.approx(2)
    assert f.projected == pytest.approx(93.125)
    assert f.margin == 3
    assert (f.lower, f.upper) == (pytest.approx(90.125), pytest.approx(96.125))
    assert view([80, 82, 84, 86, 88, 90])["label"] == "90-100 likely"


def test_two_score_ranges_wording_is_one_range():
    # Weeks 1-6 = 77..87 (sum 492); slope 2 through (3.5, 82): weeks 7-12 = 89, 91, 93, 95, 97, 99 (564),
    # weeks 13-16 clip to 100 (400). Projected = (492 + 564 + 400) / 16 = 91.0, margin 3, interval [88, 94]
    # touches 80-89 and 90-100.
    scores = [77, 79, 81, 83, 85, 87]
    f = run(scores)
    assert f.projected == pytest.approx(91.0)
    assert view(scores)["label"] == "80-100 likely"


def test_slope_clamp_gives_three_score_ranges():
    # Slope 10 clamps to 5 through (3.5, 75): week 7 = 92.5, week 8 = 97.5, weeks 9-16 clip to 100.
    # Projected = (450 + 990) / 16 = 90.0 (unclamped would be 90.625). SD 17.078, margin 10.674,
    # interval [79.33, 100.67 -> 100]: three score ranges, one forecast range.
    scores = [50, 60, 70, 80, 90, 100]
    f = run(scores)
    assert f.slope == 5
    assert f.projected == pytest.approx(90.0)
    assert f.margin == pytest.approx(10.674, abs=1e-3)
    assert f.lower == pytest.approx(79.326, abs=1e-3) and f.upper == 100
    assert view(scores)["label"] == "70-100 likely"


def test_fit_window_is_the_last_six_scored_weeks():
    # Weeks 3-8 are all 70: slope 0, weeks 9-16 project 70. Projected = (540 + 560) / 16 = 68.75.
    # SD 4.330, margin max(3, 4.330 * 8 / 16 = 2.165) = 3, interval [65.75, 71.75].
    scores = [60, 60, 70, 70, 70, 70, 70, 70]
    f = run(scores)
    assert f.slope == 0
    assert f.projected == pytest.approx(68.75)
    assert (f.lower, f.upper) == (pytest.approx(65.75), pytest.approx(71.75))
    assert view(scores)["label"] == "60-79 likely"


def test_top_clip_one_score_range():
    f = run([100] * 6)
    assert (f.projected, f.lower, f.upper) == (100, 97, 100)
    assert view([100] * 6)["label"] == "90-100 likely"


def test_bottom_clip():
    f = run([0] * 6)
    assert (f.projected, f.lower, f.upper) == (0, 0, 3)
    assert view([0] * 6)["label"] == "0-59 likely"


def test_a_gap_in_scored_weeks_uses_week_numbers_as_x():
    # Weeks 1, 3, 4 scored (60, 62, 64), week 2 not. x = 1, 3, 4: mean x 8/3, mean y 62.
    # Sxy = (-5/3)(-2) + (1/3)(0) + (4/3)(2) = 6, Sxx = 25/9 + 1/9 + 16/9 = 14/3, slope 9/7.
    # A position-based fit (x = 1, 2, 3) would give slope 2.
    f = run({1: 60, 3: 62, 4: 64}, week=4)
    assert f.available and f.slope == pytest.approx(9 / 7)


def test_fewer_than_three_scored_weeks_is_unavailable():
    assert not run({1: 80, 4: 85}, week=4).available
    v = view({1: 80, 4: 85}, week=4)  # a missed week never produces a past week
    assert v == {"state": "unavailable", "label": None, "message": "Forecast available after 1 more week of scores",
                 "caption": None}


@pytest.mark.parametrize(("scores", "week", "message"), [
    ({}, 1, "Forecast available after 3 more weeks of scores"),
    ({1: 70}, 1, "Forecast available after 2 more weeks of scores"),
    ({1: 70, 2: 72}, 2, "Forecast available after 1 more week of scores"),
    ({1: 70, 2: 72}, 9, "Forecast available after 1 more week of scores"),
])
def test_the_unavailable_message_counts_the_scored_weeks_left(scores, week, message):
    assert view(scores, week=week)["message"] == message


def test_a_student_who_started_in_week_1_gets_a_forecast_from_week_3():
    assert view({1: 70}, week=1)["message"] == "Forecast available after 2 more weeks of scores"
    assert view({1: 70, 2: 72}, week=2)["message"] == "Forecast available after 1 more week of scores"
    assert view({1: 70, 2: 72, 3: 74}, week=3)["state"] == "available"


@pytest.mark.parametrize(("flat", "touches_top"), [(87.0, True), (86.99, False)])
def test_an_interval_ending_exactly_on_a_boundary_touches_that_score_range(flat, touches_top):
    # Flat scores give margin 3: 87 -> [84, 90] touches 90-100; 86.99 -> [83.99, 89.99] does not.
    assert (run([flat] * 6).high_score_range == 4) is touches_top


def test_labels_follow_the_class_score_ranges():
    score_ranges = [{"lower": 0, "upper": 49}, {"lower": 50, "upper": 69}, {"lower": 70, "upper": 84},
             {"lower": 85, "upper": 100}]
    assert view([77] * 6, score_ranges=score_ranges)["label"] == "70-84 likely"  # interval [74, 80]
    assert view([84] * 6, score_ranges=score_ranges)["label"] == "70-100 likely"  # interval [81, 87]


def test_week_16_shows_the_final_score_range_and_no_caption():
    v = forecast_view({w: {"score": 87.3} for w in range(1, 13)}, 16, SCORE_RANGES, {"label": "80-89"})
    assert v == {"state": "final", "label": "Final score range: 80-89", "message": None, "caption": None}


def test_week_16_with_no_score_is_unavailable():
    v = forecast_view({}, 16, SCORE_RANGES, None)
    assert v == {"state": "unavailable", "label": None, "message": "Forecast available after 3 more weeks of scores",
                 "caption": None}


# --- seed cases, recomputed independently from the raw entries (see the conventions above) ----

def progress(client, student, week, class_id="c1"):
    res = client.get(f"/classes/{class_id}/students/{student}/progress", params={"week": week})
    assert res.status_code == 200, res.text
    return res.json()


SEED = [
    # class, student, week, slope, projected, SD-driven margin, lower, upper, label
    ("c1", "s07", 11, 0.001, 94.02, 3, 91.02, 97.02, "90-100 likely"),
    ("c1", "s10", 11, -1.193, 54.05, 3, 51.05, 57.05, "0-59 likely"),
    ("c1", "s03", 11, 0.908, 63.51, 3, 60.51, 66.51, "60-69 likely"),
    # s13: week 6 is a real 0; last-6 slope 11.234 clamps to 5; SD 22.48, margin 22.48 * 5 / 16 = 7.03
    ("c1", "s13", 11, 5, 77.06, 7.03, 70.03, 84.08, "70-89 likely"),
    # s24 joined in week 4: weeks 4-6 are 78.89, 80.67, 84.22, slope 2.667
    ("c1", "s24", 6, 2.667, 92.56, 3, 89.56, 95.56, "80-100 likely"),
    ("c2", "t04", 11, 1.35, 65.17, 3, 62.17, 68.17, "60-69 likely"),
    ("c2", "t12", 11, -3.557, 79.25, 3.01, 76.24, 82.26, "70-89 likely"),
    # t13: real 0 at the start of the fit window; slope 13.943 clamps to 5; interval upper 100.4 -> 100
    ("c2", "t13", 11, 5, 93.38, 8.93, 84.44, 100, "80-100 likely"),
]


@pytest.mark.parametrize(("class_id", "student", "week", "slope", "projected", "margin", "lower", "upper", "label"),
                         SEED)
def test_seed_forecasts_match_hand_calculations(app, instructor, class_id, student, week, slope, projected,
                                                margin, lower, upper, label):
    snap = app.state.ctx.service.snapshot(class_id)
    student_obj = next(s for s in snap.students if s.id == student)
    weekly = service.weekly_results(snap, student_obj, week)
    f = SimpleProjection().forecast({w: r["score"] for w, r in weekly.items()}, week, SCORE_RANGES)
    assert f.slope == pytest.approx(slope, abs=6e-3 if abs(slope) < 5 else 0)
    assert f.projected == pytest.approx(projected, abs=6e-3)
    assert f.margin == pytest.approx(margin, abs=6e-3)
    assert f.lower == pytest.approx(lower, abs=6e-3)
    assert f.upper == pytest.approx(upper, abs=6e-3)
    assert progress(instructor, student, week, class_id)["forecast"]["label"] == label


def test_c1_s24_has_too_few_scored_weeks_at_week_5(instructor):
    # Joined in week 4: only weeks 4 and 5 are scored, so the forecast waits (by scored weeks, not week number).
    f = progress(instructor, "s24", 5)["forecast"]
    assert f == {"state": "unavailable", "label": None, "message": "Forecast available after 1 more week of scores",
                 "caption": None}


def test_a_student_with_no_score_sees_no_score_range_and_the_unavailable_message(instructor):
    p = progress(instructor, "s24", 3)
    assert p["scoreRange"] is None
    assert p["forecast"]["message"] == "Forecast available after 3 more weeks of scores"


# --- API ---------------------------------------------------------------------------------

def test_available_forecast_carries_the_exact_caption(ada):
    f = progress(ada, "s01", 8)["forecast"]
    assert f["state"] == "available" and f["label"].endswith(" likely") and f["caption"] == FORECAST_CAPTION
    assert FORECAST_CAPTION.startswith("A projection from your scores so far this term")


def test_week_16_is_the_final_score_range(ada):
    p = progress(ada, "s01", 16)
    assert p["forecast"] == {"state": "final", "label": f"Final score range: {p['scoreRange']['label']}", "message": None,
                             "caption": None}


def test_the_selected_week_changes_the_forecast(instructor):
    labels = {progress(instructor, "s13", w)["forecast"]["label"] for w in (3, 5, 8, 11)}
    assert len(labels) > 1


def test_new_score_range_boundaries_change_the_labels_without_a_restart(instructor):
    before = progress(instructor, "s03", 11)["forecast"]["label"]
    assert before == "60-69 likely"
    new = [{"lower": 0, "upper": 49}, {"lower": 50, "upper": 79}, {"lower": 80, "upper": 100}]
    assert instructor.put("/classes/c1/settings", json={"scoreRanges": new}).status_code == 200
    assert progress(instructor, "s03", 11)["forecast"]["label"] == "50-79 likely"


def test_a_fake_forecaster_is_used_by_the_service(instructor, monkeypatch):
    class Fake:
        def forecast(self, weekly_scores, week, score_ranges):
            return Forecast(low_score_range=0, high_score_range=len(score_ranges) - 1)

    monkeypatch.setattr(service, "FORECASTER", Fake())
    f = progress(instructor, "s01", 8)["forecast"]
    assert f["label"] == "0-100 likely" and f["state"] == "available"


def test_a_student_cannot_read_another_students_forecast(ada):
    assert ada.get("/classes/c1/students/s02/progress", params={"week": 8}).status_code == 403


def test_no_number_or_grade_word_leaves_the_api(app):
    banned = re.compile(r"slope|margin|projected|stddev|\bsd\b|\bgrade\b|\b[A-F][+-]?\b grade", re.I)
    for student in ("s01", "s13", "s24"):
        body = _client(app, student).get(f"/classes/c1/students/{student}/progress", params={"week": 11}).json()
        assert set(body["forecast"]) == {"state", "label", "message", "caption"}
        assert not banned.search(json.dumps(body["forecast"]))
        assert not re.search(r"\d+\.\d", json.dumps(body["forecast"]))


def test_distribution_has_no_forecast(ada, instructor):
    for client in (ada, instructor):
        body = client.get("/classes/c1/distribution/score-ranges", params={"week": 11}).json()
        assert "forecast" not in json.dumps(body).lower()


def test_every_students_responses_hold_only_their_own_forecast(app):
    # For every seed student, their /progress forecast equals what the instructor sees for that student,
    # and no response from /progress or /distribution/score-ranges carries any other student's id.
    instructor = _client(app, "i1")
    for class_id in ("c1", "c2"):
        for s in app.state.ctx.db.list_students(class_id):
            me = _client(app, s.id)
            for week in (3, 11, 16):
                own = progress(me, s.id, week, class_id)
                assert own["forecast"] == progress(instructor, s.id, week, class_id)["forecast"]
                dist = me.get(f"/classes/{class_id}/distribution/score-ranges", params={"week": week}).text
                assert "forecast" not in dist
                text = json.dumps(own) + dist
                for other in app.state.ctx.db.list_students(class_id):
                    if other.id != s.id:
                        assert f'"{other.id}"' not in text
