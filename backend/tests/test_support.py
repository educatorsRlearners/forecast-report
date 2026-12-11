"""The support module: factors, levels, focus area, goals and digest status (spec 9.1 to 9.4, issue #181)."""

import re
from fractions import Fraction as F

import pytest

from app import support as s
from app.routers.support import BACK_ON_TRACK_NOW, EMPTY_DIGEST, STATUS_LABELS

ALL_WEEKS = set(range(1, 12))


def data(*, hw=(95, 100), att=(95, 100), part=(95, 100), scores=None, hours=30.0, entry_weeks=None, joined=1):
    scores = scores if scores is not None else {w: 80.0 for w in range(1, 12)}
    tallies = {}
    for key, tally, weekly in (("homework", hw, 5), ("attendance", att, 3), ("participation", part, 15)):
        if tally is not None:
            tallies[key] = s.Tally(tally[0], tally[1], weekly)
    return s.StudentData(weekly_scores=scores, tallies=tallies,
                         entry_weeks=frozenset(ALL_WEEKS if entry_weeks is None else entry_weeks),
                         joined_week=joined, hours=hours)


def band_of(key, value):
    return s.classify(key, value)


def test_percentage_boundaries():
    assert band_of("work_submitted", F(95)) == "on_track"
    assert band_of("work_submitted", F("94.9")) == "could_help"
    assert band_of("work_submitted", F(80)) == "could_help"
    assert band_of("work_submitted", F("79.9")) == "needs_support"
    assert [band_of("attendance", v) for v in (85, 84.9, 70, 69.9)] == [
        "on_track", "could_help", "could_help", "needs_support"]
    assert [band_of("participation", v) for v in (70, 69.9, 50, 49.9)] == [
        "on_track", "could_help", "could_help", "needs_support"]


def test_score_weeks_and_hours_boundaries():
    assert band_of("on_track_to_pass", 59.9) == "needs_support"
    assert s.classify("on_track_to_pass", 60, 60) == "could_help"
    assert s.classify("on_track_to_pass", 69.9, 60) == "could_help"
    assert s.classify("on_track_to_pass", 70, 60) == "on_track"
    assert s.classify("on_track_to_pass", 71.9, 62) == "could_help"  # the pass mark moves with the score ranges
    assert [band_of("steady_progress", n) for n in (1, 2, 3)] == ["on_track", "could_help", "needs_support"]
    assert [band_of("records_complete", n) for n in (0, 1, 2)] == ["on_track", "could_help", "needs_support"]
    assert [band_of("manageable_workload", h) for h in (49.5, 50, 59.5, 60)] == [
        "on_track", "could_help", "could_help", "needs_support"]


def test_steady_progress_compares_scored_weeks_and_skips_an_unscored_one():
    assert s.falling_weeks({3: 70, 4: 65, 6: 60, 7: 55}) == 3  # week 5 has no score
    assert s.falling_weeks({1: 50, 2: 60, 3: 59, 4: 58}) == 2
    assert s.falling_weeks({1: 50, 2: 50}) == 0
    assert s.falling_weeks({1: 50}) == 0


def test_records_complete():
    assert s.missing_weeks(ALL_WEEKS, ALL_WEEKS, 1, 11) == 0
    assert s.missing_weeks(ALL_WEEKS - {11}, ALL_WEEKS, 1, 11) == 1
    assert s.missing_weeks(ALL_WEEKS - {10, 11}, ALL_WEEKS, 1, 11) == 2
    # A week in which nobody in the class has entries is skipped.
    assert s.missing_weeks(ALL_WEEKS - {10, 11}, ALL_WEEKS - {10}, 1, 11) == 1
    # Weeks before the student joined stop the count.
    assert s.missing_weeks(set(), ALL_WEEKS, 8, 11) == 4
    # Isla Bennett (joined week 4, entries from week 4) has none missing in week 11.
    assert s.missing_weeks(set(range(4, 12)), ALL_WEEKS, 4, 11) == 0
    isla = s.factors_for(data(entry_weeks=set(range(4, 12)), joined=4), ALL_WEEKS, 11)
    assert next(f for f in isla if f.key == "records_complete").band == "on_track"


def test_factors_have_every_field_and_not_reported_cases():
    factors = s.factors_for(data(hw=None, hours=None), ALL_WEEKS, 11)
    assert [f.key for f in factors] == s.FACTOR_ORDER
    by_key = {f.key: f for f in factors}
    assert by_key["work_submitted"].band == "not_reported" and by_key["work_submitted"].code == "n/a"
    assert by_key["manageable_workload"].band == "not_reported" and by_key["manageable_workload"].value is None
    attendance = by_key["attendance"]
    assert (attendance.label, attendance.opposite, attendance.band, attendance.code, attendance.value,
            attendance.unit, attendance.depth) == ("Attendance", "missed sessions", "on_track", "+", 95.0, "%", None)


def factor(band):
    return s.Factor("x", "X", "y", band, s.CODES[band], 1, "%", None)


@pytest.mark.parametrize("factor_bands,level", [
    ([], "on_track"),
    (["could_help"], "on_track"),
    (["could_help", "could_help"], "check_in"),
    (["needs_support"], "check_in"),
    (["needs_support", "could_help", "could_help"], "check_in"),
    (["needs_support", "needs_support"], "support_recommended"),
    (["needs_support"] * 3, "priority_support"),
    (["needs_support"] * 4, "priority_support"),
    (["not_reported"] * 3, "on_track"),
    (["needs_support", "not_reported", "not_reported"], "check_in"),
])
def test_levels(factor_bands, level):
    assert s.level_of([factor(b) for b in factor_bands]) == level


def focus(d, week=11, pass_mark=60, entry_weeks=None):
    result = s.evaluate(d, ALL_WEEKS, week, pass_mark)
    return result, (result.focus_area.key if result.focus_area else None)


def test_dara_work_handed_in_beats_attendance():
    dara = data(hw=(39, 55), att=(22, 33), part=(145, 165), hours=None, scores={w: 75.1 for w in range(1, 12)})
    result, key = focus(dara)
    depths = {f.key: f.depth for f in result.factors if f.depth is not None}
    assert key == "work_submitted"
    assert depths == {"work_submitted": (80 - F(39 * 100, 55)) / 80, "attendance": (70 - F(22 * 100, 33)) / 70}
    assert round(float(depths["work_submitted"]), 3) == 0.114 and round(float(depths["attendance"]), 3) == 0.048
    assert result.level == "support_recommended"
    assert result.focus_area.goal == "Hand in the next 10 homework tasks to move work handed in toward 80%."


def test_jonas_steady_progress_wins_on_depth():
    scores = {w: 55.0 for w in range(1, 8)} | {8: 64.22, 9: 57.56, 10: 55.78, 11: 50.42}
    jonas = data(hw=(38, 55), att=(17, 33), part=(74, 165), hours=None, scores=scores)
    result, key = focus(jonas)
    depths = {f.key: f.depth for f in result.factors if f.depth is not None}
    assert key == "steady_progress" and depths["steady_progress"] == F(1, 3)
    assert depths["attendance"] == (70 - F(17 * 100, 33)) / 70 and round(float(depths["attendance"]), 3) == 0.264
    assert round(float(depths["work_submitted"]), 3) == 0.136
    assert round(float(depths["participation"]), 3) == 0.103  # the issue says 0.104; exact value is 0.10303
    assert round(float(depths["on_track_to_pass"]), 3) == 0.072
    assert result.level == "priority_support"
    assert result.focus_area.goal == "Aim to beat last week's score of 50.4 this week."


def test_ben_manageable_workload_beats_work_handed_in():
    ben = data(hw=(42, 55), att=(33, 33), part=(145, 165), hours=72.0, scores={w: 87.6 for w in range(1, 12)})
    result, key = focus(ben)
    depths = {f.key: f.depth for f in result.factors if f.depth is not None}
    assert key == "manageable_workload"
    assert depths == {"manageable_workload": F(72 - 60, 60), "work_submitted": (80 - F(42 * 100, 55)) / 80}
    assert depths["manageable_workload"] == F(1, 5)
    assert result.level == "support_recommended"
    assert result.focus_area.goal == "Talk with your instructor about bringing your week under 50 hours."
    # Without the 72-hour week, Ben's own work handed in is his focus area.
    assert focus(data(hw=(42, 55), att=(33, 33), part=(145, 165), hours=30.0))[1] == "work_submitted"


def test_no_focus_area_when_nothing_needs_support():
    amara = data(hw=(55, 55), att=(33, 33), part=(165, 165), hours=30.0, scores={w: 91.7 for w in range(1, 12)})
    result, key = focus(amara)
    assert key is None and result.level == "on_track"
    # A could-help factor never becomes a focus area (MVP decision 1).
    could = data(hw=(85, 100), att=(80, 100), part=(60, 100), hours=55.0)
    result, key = focus(could)
    assert key is None and result.level == "check_in"


def test_three_way_tie_goes_by_spec_order():
    tie = dict(att=(63, 100), part=(45, 100), hours=None)
    result, key = focus(data(hw=(72, 100), **tie))
    assert {f.depth for f in result.factors if f.depth is not None} == {F(1, 10)}
    assert key == "work_submitted"
    assert focus(data(hw=(95, 100), **tie))[1] == "attendance"
    assert focus(data(hw=(95, 100), att=(95, 100), part=(45, 100), hours=None))[1] == "participation"


def test_goals_from_hand_calculations():
    ben = data(hw=(42, 55))
    assert s.goal_for("work_submitted", ben, 11) == "Hand in the next 10 homework tasks to reach 80%."
    assert s._items_needed(F(42), F(55), F(80)) == 10 and (42 + 10) / (55 + 10) == 0.8
    dara = data(hw=(39, 55), att=(22, 33))
    assert s.goal_for("attendance", dara, 11) == "Attend the next 4 sessions to bring attendance to 70%."
    assert s._items_needed(F(22), F(33), F(70)) == 4 and round(26 / 37 * 100, 1) == 70.3
    assert s._items_needed(F(39), F(55), F(80)) == 25
    jonas = data(att=(17, 33))
    assert s._items_needed(F(17), F(33), F(70)) == 21
    assert s.goal_for("attendance", jonas, 11) == "Attend the next 6 sessions to move attendance toward 70%."
    assert s.goal_for("participation", jonas, 11) == "Contribute in each of the next 2 sessions."
    assert s.goal_for("records_complete", jonas, 11) == "Check with your instructor that this week's work has been recorded."


def test_average_goal():
    falling = data(scores={1: 58, 2: 56, 3: 54})
    assert s.average_needed(falling.weekly_scores, 60) == 66
    assert s.goal_for("on_track_to_pass", falling, 3) == "Average 66 or more over the next 2 weeks to pass the 60 mark."
    hopeless = data(scores={1: 5, 2: 5, 3: 5})
    assert s.average_needed(hopeless.weekly_scores, 60) > 100
    assert s.goal_for("on_track_to_pass", hopeless, 3) == "Talk to your instructor about a plan to reach the pass mark."


def test_digest_status():
    assert s.digest_status("check_in", "on_track") == "new"
    assert s.digest_status("check_in", "check_in") == "still"
    assert s.digest_status("priority_support", "support_recommended") == "still"
    assert s.digest_status("on_track", "check_in") == "back_on_track"
    assert s.digest_status("on_track", "on_track") is None
    assert s.digest_status("check_in", None, first_week=True) == "new"  # week 1
    assert s.digest_status("support_recommended", None) == "new"  # joined after last week
    assert s.digest_status("on_track", None) is None


BANNED = ["risk", "at risk", "flagged", "failing", "weak", "poor", "attempted", "lazy", "behind"]


def test_no_banned_word_in_any_string_the_module_returns():
    goals = []
    for key in s.FACTOR_ORDER:
        for d in (data(hw=(39, 55), att=(22, 33)), data(hw=(42, 55), att=(30, 33)), data(scores={1: 5, 2: 5, 3: 5})):
            goals.append(s.goal_for(key, d, 11))
    texts = s.all_strings() + goals + [EMPTY_DIGEST, BACK_ON_TRACK_NOW, *STATUS_LABELS.values()]
    for text in texts:
        for word in BANNED:
            assert not re.search(rf"\b{word.replace(' ', r'\s+')}\b", text, re.I), (word, text)


def test_back_on_track_sentences_describe_the_work():
    from app.routers.support import _now_text

    def fac(key, value, unit, exact=None):
        return s.Factor(key, "Attendance", "x", "on_track", "+", value, unit, None, exact)

    assert _now_text(fac("attendance", 78.0, "%", F(78))) == "attendance now 78%"
    assert _now_text(fac("steady_progress", 0, "weeks")) == "weekly score no longer falling"
    assert _now_text(fac("records_complete", 0, "weeks")) == "this week's work is recorded"
    assert _now_text(fac("manageable_workload", 40.0, "hours")) == "this week is under 50 hours"
    assert _now_text(fac("on_track_to_pass", 64.2, "points")) == "term score now 64.2, at or above the pass mark"
