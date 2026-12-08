"""Phase 4 commitments (#129): limits, study minimums, approval, weekly updates, distributions, change log."""
# ruff: noqa: RUF001

import json

import pytest
from fastapi.testclient import TestClient

from app.commitments import (
    SMALL_RANGES,
    STUDY_RANGES,
    distribution,
    minimums,
    range_index,
    resolve_week,
    weekly_total,
    workload_band,
)
from tests.conftest import overhead, registrar_other_classes, study_other

C1 = "/classes/c1"


def client(app, token):
    c = TestClient(app)
    c.headers.update({"Authorization": f"Bearer {token}"})
    return c


def p(sid, cid="c1"):
    return {"classId": cid, "studentId": sid}


def baseline(**over):
    """A valid baseline for the seeded 3-credit class: study this 6, no other classes."""
    return {"work": 10, "childcare": 0, "eldercare": 0, "study_this": 6, **over}


def put(student, sid, body, cid="c1"):
    body = {"study_other": study_other(sid, cid), **body}
    return student.put("/me/commitments/baseline", params=p(sid, cid), json=body)


def approve(instructor, student, sid, body=None, week=1, message=None):
    r = put(student, sid, body or baseline())
    assert r.status_code == 200, r.text
    bid = r.json()["baseline"]["id"]
    d = instructor.post(f"{C1}/commitments/baselines/{bid}/decide",
                        json={"decision": "approved", "effectiveFromWeek": week, "message": message})
    assert d.status_code == 200, d.text
    return bid


def week(student, sid, n):
    comm = student.get("/me/commitments", params=p(sid)).json()
    return next(w for w in comm["byWeek"] if w["week_number"] == n)


# Pure rules


def test_workload_band_cut_points():
    assert workload_band(49.5) == "on_track"
    assert workload_band(50) == "could_help"
    assert workload_band(59.5) == "could_help"
    assert workload_band(60) == "needs_support"


def test_weekly_total_adds_every_section():
    hours = {"work": 10, "childcare": 5, "eldercare": 2, "study_this": 6, "study_other": 8,
             "activities": [{"type": "club_sport", "hours": 4}, {"type": "other", "hours": 1}],
             "other_classes": [{"name": "A", "credits": 4, "class_time": 4}, {"name": "B", "credits": 2, "class_time": 2}]}
    assert weekly_total(hours, 3) == 3 + 6 + 8 + 6 + 10 + 5 + 2 + 5


def test_minimums_use_ratio_times_credits():
    hours = {"other_classes": [{"name": "A", "credits": 4, "class_time": 0}, {"name": "B", "credits": 8, "class_time": 0}]}
    assert minimums(hours, 2, 3) == {"this": 6, "other": 24}
    assert minimums({"other_classes": []}, 2, 3) == {"this": 6, "other": 0}


@pytest.mark.parametrize("value,label", [(0, "0–9"), (9.5, "0–9"), (10, "10–19"), (29.5, "20–29"), (30, "30+")])
def test_study_ranges(value, label):
    assert STUDY_RANGES[range_index(value, STUDY_RANGES)][0] == label


@pytest.mark.parametrize("value,label", [(0, "0"), (0.5, "1–5"), (5, "1–5"), (5.5, "6–15"), (15, "6–15"),
                                         (15.5, "16+"), (40, "16+")])
def test_small_ranges(value, label):
    assert SMALL_RANGES[range_index(value, SMALL_RANGES)][0] == label


def test_resolve_week_effective_week_and_replacement():
    def row(bid, status, effective, work):
        return {"id": bid, "status": status, "effective_from_week": effective, "work_hours": work,
                "childcare_hours": 0, "eldercare_hours": 0, "activities": [], "other_classes": [],
                "study_this_hours": 6, "study_other_hours": 0}

    old, new = row("b1", "superseded", 1, 10), row("b2", "approved", 8, 30)
    assert resolve_week([old, new], [], 7)["hours"]["work"] == 10
    assert resolve_week([old, new], [], 8)["hours"]["work"] == 30
    assert resolve_week([row("b3", "approved", 5, 1)], [], 4)["source"] == "before-effective"
    assert resolve_week([row("b4", "pending", None, 1), row("b5", "rejected", None, 1)], [], 3)["source"] == "none"


def test_distribution_counts_and_marks_own_range():
    mine = {"work": 3, "childcare": 0, "eldercare": 0, "activities": [], "other_classes": [],
            "study_this": 12, "study_other": 0}
    far = {**mine, "work": 20, "study_this": 35}
    result = distribution([mine, far, None], mine)
    work = next(c for c in result["categories"] if c["key"] == "work")
    assert [r["count"] for r in work["ranges"]] == [0, 1, 0, 1]
    assert [r["mine"] for r in work["ranges"]] == [False, True, False, False]
    assert result["not_reported"] == 1 and result["you_reported"] is True


# Limits


@pytest.mark.parametrize("patch", [
    {"work": 80.5}, {"work": 10.25}, {"childcare": 81}, {"eldercare": -1},
    {"activities": [{"type": "club_sport", "hours": 40.5}]},
    {"activities": [{"type": "club_sport", "hours": 0.25}]},
    {"activities": [{"type": "club_sport", "hours": 1}] * 11},
    {"other_classes": [{"name": "A", "credits": 11, "class_time": 1}]},
    {"other_classes": [{"name": "A", "credits": 1, "class_time": 21}]},
    {"other_classes": [{"name": "x" * 41, "credits": 1, "class_time": 1}]},
    {"other_classes": [{"name": "A", "credits": 0.5, "class_time": 0}] * 11},
])
def test_values_outside_limits_are_422(ada, patch):
    assert put(ada, "s01", baseline(**patch)).status_code == 422


def test_limits_at_the_edge_are_accepted(app, ada):
    assert put(ada, "s01", baseline(work=80)).status_code == 200  # 3 + 6 + 80 = 89 hours
    ten = [{"name": f"C{i}", "credits": 0, "class_time": 0} for i in range(10)]
    assert put(ada, "s01", baseline(other_classes=ten)).status_code == 200
    activities = [{"type": "club_sport", "hours": 0.5}] * 10
    assert put(ada, "s01", baseline(activities=activities)).status_code == 200


def test_unknown_activity_type_is_422(ada):
    r = put(ada, "s01", baseline(activities=[{"type": "Chess club (free text)", "hours": 2}]))
    assert r.status_code == 422 and "activity type" in r.json()["message"]


def test_a_week_over_120_hours_is_refused_with_the_total(ada):
    base = 3 + 6 + overhead("s01")  # class time, study, and the registrar's other classes: 3 + 6 + 27 = 36
    r = put(ada, "s01", baseline(work=80, childcare=40))  # 36 + 80 + 40 = 156
    assert r.status_code == 422
    assert str(int(base + 120)) in r.json()["message"] and "120" in r.json()["message"]
    # exactly 120 is allowed
    assert put(ada, "s01", baseline(work=80, childcare=120 - 80 - base)).status_code == 200


def test_student_endpoints_need_a_student(anon, instructor):
    assert put(anon, "s01", baseline()).status_code == 401
    assert put(instructor, "s01", baseline()).status_code == 403
    assert instructor.put("/me/commitments/weeks/16", params=p("s01"), json={"work": 1}).status_code == 403
    assert anon.put("/me/commitments/weeks/16", params=p("s01"), json={"work": 1}).status_code == 401


# Class settings


def test_not_ready_until_credits_and_class_time_are_set(instructor, ada):
    assert instructor.patch(f"{C1}/commitments/settings", json={"credits": None}).status_code == 200
    settings = ada.get(f"{C1}/commitments/settings").json()
    assert settings["ready"] is False
    r = put(ada, "s01", baseline())
    assert r.status_code == 409 and "Not ready yet" in r.json()["message"]
    instructor.patch(f"{C1}/commitments/settings", json={"credits": 3})
    assert ada.get(f"{C1}/commitments/settings").json()["ready"] is True
    assert put(ada, "s01", baseline()).status_code == 200


def test_settings_defaults_and_roles(instructor, ada, anon, app):
    s = ada.get(f"{C1}/commitments/settings").json()
    assert s["credits"] == 3 and s["class_time"] == 3 and s["study_ratio"] == 2
    assert [t["label"] for t in s["activity_types"]][:2] == ["University team", "Club sport"]
    assert len(s["activity_types"]) == 8
    assert anon.get(f"{C1}/commitments/settings").status_code == 401
    assert ada.patch(f"{C1}/commitments/settings", json={"credits": 4}).status_code == 403
    assert anon.patch(f"{C1}/commitments/settings", json={"credits": 4}).status_code == 401
    assert client(app, "t01").get(f"{C1}/commitments/settings").status_code == 403  # a c2 student


@pytest.mark.parametrize("patch", [{"study_ratio": 0.5}, {"study_ratio": 4.5}, {"study_ratio": 2.25},
                                   {"credits": 11}, {"credits": 0}, {"class_time": 21}])
def test_settings_outside_limits_are_422(instructor, patch):
    assert instructor.patch(f"{C1}/commitments/settings", json=patch).status_code == 422


@pytest.mark.parametrize("ratio", [1, 1.5, 3, 4])
def test_study_ratio_in_half_steps_is_accepted(instructor, ratio):
    assert instructor.patch(f"{C1}/commitments/settings", json={"study_ratio": ratio}).json()["study_ratio"] == ratio


def test_activity_types_can_be_added_renamed_and_hidden_but_not_removed(instructor, ada):
    types = instructor.get(f"{C1}/commitments/settings").json()["activity_types"]
    edited = [dict(t) for t in types]
    edited[0]["label"] = "Varsity team"
    edited[1]["hidden"] = True
    edited.append({"label": "Debate", "hidden": False})
    saved = instructor.patch(f"{C1}/commitments/settings", json={"activity_types": edited}).json()["activity_types"]
    assert saved[0]["label"] == "Varsity team" and saved[1]["hidden"] is True
    assert saved[-1]["id"] == "debate" and len(saved) == 9
    assert instructor.patch(f"{C1}/commitments/settings", json={"activity_types": edited[1:]}).status_code == 422
    # a hidden type cannot be picked for a new entry, a new one can
    assert put(ada, "s01", baseline(activities=[{"type": "club_sport", "hours": 2}])).status_code == 422
    assert put(ada, "s01", baseline(activities=[{"type": "debate", "hours": 2}])).status_code == 200


def test_a_hidden_type_stays_on_existing_entries(app, instructor):
    s01 = client(app, "s01")  # the seeded baseline already has a volunteering activity
    types = instructor.get(f"{C1}/commitments/settings").json()["activity_types"]
    for t in types:
        t["hidden"] = t["id"] == "volunteering"
    instructor.patch(f"{C1}/commitments/settings", json={"activity_types": types})
    again = baseline(activities=[{"type": "volunteering", "hours": 4}])
    assert put(s01, "s01", again).status_code == 200
    assert put(s01, "s01", baseline(activities=[{"type": "club_sport", "hours": 4}])).status_code == 200
    s10 = client(app, "s10")
    assert put(s10, "s10", again).status_code == 422


# Study minimums


def test_study_below_the_class_minimum_names_it(ada):
    r = put(ada, "s01", baseline(study_this=5.5))
    assert r.status_code == 422
    assert "at least 6 hours" in r.json()["message"] and "this class" in r.json()["message"]


def test_the_other_class_floor_follows_the_registrar_schedule(ada):
    floor = study_other("s01")  # s01's schedule has 9 other credits: 2 hours each
    assert floor == 18
    r = put(ada, "s01", baseline(study_other=floor - 0.5))
    assert r.status_code == 422 and "at least 18 hours" in r.json()["message"] and "9 credits" in r.json()["message"]
    assert put(ada, "s01", baseline(study_other=floor)).status_code == 200


def test_other_classes_a_student_enters_cannot_lower_the_floor_and_are_replaced_by_the_schedule(ada):
    invented = [{"name": "Nothing else", "credits": 0, "class_time": 0}]
    assert put(ada, "s01", baseline(other_classes=invented, study_other=0)).status_code == 422
    r = put(ada, "s01", baseline(other_classes=invented))
    assert r.status_code == 200
    assert r.json()["baseline"]["other_classes"] == registrar_other_classes("s01")


def test_the_ratio_changes_the_minimum(instructor, ada):
    instructor.patch(f"{C1}/commitments/settings", json={"study_ratio": 3})
    assert put(ada, "s01", baseline(study_this=6)).status_code == 422
    assert put(ada, "s01", baseline(study_this=9)).status_code == 422  # the other-class floor is now 3 hours a credit: 27
    assert put(ada, "s01", baseline(study_this=9, study_other=27)).status_code == 200


# Approval


def test_a_pending_baseline_counts_nowhere(app, instructor):
    s10 = client(app, "s10")
    assert put(s10, "s10", baseline(work=60)).status_code == 200
    assert week(s10, "s10", 16)["source"] == "none" and week(s10, "s10", 16)["total"] is None
    dist = s10.get(f"{C1}/distribution/time", params={"week": 16}).json()
    assert dist["you_reported"] is False
    for cat in dist["categories"]:
        assert not any(r["mine"] for r in cat["ranges"])


def test_the_queue_shows_sections_total_and_band(app, instructor):
    s10 = client(app, "s10")
    body = baseline(work=30, childcare=10, eldercare=5, activities=[{"type": "club_sport", "hours": 6}])
    put(s10, "s10", body)
    entry = next(e for e in instructor.get(f"{C1}/commitments/pending").json() if e["student_id"] == "s10")
    # class time 3 + study 6 + other class time 15 + study 30 (15 registrar credits) + work 30 + care 10 + 5 + activity 6
    assert entry["weekly_total"] == 105
    assert entry["workload_band"] == "needs_support" and entry["flagged"] is True
    b = entry["baseline"]
    assert b["activities"] == [{"type": "club_sport", "hours": 6}]
    assert b["other_classes"] == registrar_other_classes("s10")
    assert (b["study_this_hours"], b["study_other_hours"]) == (6, 30)
    # s03's seeded baseline: 14 credits in all (11 other), so 11 class + 22 study hours on top of its old 23
    quiet = next(e for e in instructor.get(f"{C1}/commitments/pending").json() if e["student_id"] == "s03")
    assert quiet["weekly_total"] == 23 + 11 + 22 and quiet["workload_band"] == "could_help" and quiet["flagged"] is True


def test_the_queue_is_instructor_only(ada, anon):
    assert ada.get(f"{C1}/commitments/pending").status_code == 403
    assert anon.get(f"{C1}/commitments/pending").status_code == 401


@pytest.mark.parametrize("total,band,flagged", [(49.5, "on_track", False), (50, "could_help", True),
                                               (59.5, "could_help", True), (60, "needs_support", True)])
def test_band_cut_points_in_the_queue(app, instructor, total, band, flagged):
    s01 = client(app, "s01")
    put(s01, "s01", baseline(work=total - (9 + overhead("s01"))))  # 3 class + 6 study + the other classes + work
    entry = next(e for e in instructor.get(f"{C1}/commitments/pending").json() if e["student_id"] == "s01")
    assert entry["weekly_total"] == total
    assert entry["workload_band"] == band and entry["flagged"] is flagged


def test_the_decision_message_limit_and_the_student_sees_it(app, instructor):
    s10 = client(app, "s10")
    bid = put(s10, "s10", baseline()).json()["baseline"]["id"]
    url = f"{C1}/commitments/baselines/{bid}/decide"
    assert instructor.post(url, json={"decision": "approved", "message": "x" * 501}).status_code == 422
    assert instructor.post(url, json={"decision": "approved", "effectiveFromWeek": 2,
                                      "message": "x" * 500}).status_code == 200
    seen = s10.get("/me/commitments", params=p("s10")).json()["baseline"]
    assert seen["message"] == "x" * 500 and seen["status"] == "approved"
    assert instructor.post(url, json={"decision": "approved"}).status_code == 409
    assert instructor.post(url, json={"decision": "rejected"}).status_code == 409


def test_a_rejected_baseline_counts_nowhere_and_can_be_replaced(app, instructor):
    s10 = client(app, "s10")
    bid = put(s10, "s10", baseline()).json()["baseline"]["id"]
    instructor.post(f"{C1}/commitments/baselines/{bid}/decide",
                    json={"decision": "rejected", "message": "Please check your work hours."})
    comm = s10.get("/me/commitments", params=p("s10")).json()
    assert comm["baseline"]["status"] == "rejected" and comm["baseline"]["message"] == "Please check your work hours."
    assert comm["activeBaseline"] is None and week(s10, "s10", 16)["source"] == "none"
    assert put(s10, "s10", baseline(work=12)).json()["baseline"]["status"] == "pending"


def test_resubmitting_replaces_the_waiting_baseline(app, instructor):
    s10 = client(app, "s10")
    put(s10, "s10", baseline(work=5))
    put(s10, "s10", baseline(work=6))
    mine = [e for e in instructor.get(f"{C1}/commitments/pending").json() if e["student_id"] == "s10"]
    assert len(mine) == 1 and mine[0]["baseline"]["work_hours"] == 6


def test_the_total_in_a_week_matches_a_hand_calculation(app, instructor):
    s10 = client(app, "s10")
    approve(instructor, s10, "s10", baseline(work=12, childcare=6, activities=[{"type": "volunteering", "hours": 3}]))
    wk = week(s10, "s10", 16)
    # class 3 + study 6 + other class time 15 + other study 30 (s10's 15 registrar credits) + work 12 + care 6 + 3
    assert wk["total"] == 3 + 6 + 15 + 30 + 12 + 6 + 3 and wk["band"] == "needs_support"


def test_a_new_baseline_replaces_the_old_from_the_chosen_week(app, instructor):
    s10 = client(app, "s10")
    old = approve(instructor, s10, "s10", baseline(work=10), week=3)
    approve(instructor, s10, "s10", baseline(work=30), week=9)
    assert week(s10, "s10", 2)["source"] == "before-effective" and week(s10, "s10", 2)["total"] is None
    assert week(s10, "s10", 3)["hours"]["work"] == 10
    assert week(s10, "s10", 8)["hours"]["work"] == 10
    assert week(s10, "s10", 9)["hours"]["work"] == 30
    assert week(s10, "s10", 16)["hours"]["work"] == 30
    assert not any(e["baseline"]["id"] == old for e in instructor.get(f"{C1}/commitments/pending").json())
    log = instructor.get(f"{C1}/commitments/change-log", params={"studentId": "s10"}).json()
    assert [e["action"] for e in log].count("baseline.approve") == 2


def test_a_mid_term_baseline_waits_in_the_queue_and_the_old_one_keeps_counting(app, instructor):
    ada = client(app, "s01")  # seeded approved baseline: work 12, effective week 1
    before = week(ada, "s01", 16)["hours"]["work"]
    put(ada, "s01", baseline(work=44))
    assert week(ada, "s01", 16)["hours"]["work"] == before
    assert any(e["student_id"] == "s01" for e in instructor.get(f"{C1}/commitments/pending").json())


# Weekly updates


def test_weekly_update_takes_effect_at_once_for_that_week_only(app, instructor):
    s10 = client(app, "s10")
    approve(instructor, s10, "s10", baseline(work=10))
    r = s10.put("/me/commitments/weeks/16", params=p("s10"),
                json={"work": 25, "activities": [{"type": "club_sport", "hours": 5}],
                      "other_classes": [{"name": "ENG 110", "credits": 3, "class_time": 3}]})
    assert r.status_code == 200
    w16, w15 = week(s10, "s10", 16), week(s10, "s10", 15)
    assert w16["source"] == "weekly" and w16["hours"]["work"] == 25
    # the study plan carries over from the baseline, and the other classes stay the registrar's, not the 3 sent
    assert w16["total"] == 3 + 6 + 15 + 30 + 25 + 5
    assert w16["hours"]["other_classes"] == registrar_other_classes("s10")
    assert w15["source"] == "baseline" and w15["total"] == 3 + 6 + 15 + 30 + 10


def test_weekly_updates_refuse_the_study_plan_other_weeks_and_a_missing_baseline(app, instructor):
    s10 = client(app, "s10")
    url = "/me/commitments/weeks/16"
    assert s10.put(url, params=p("s10"), json={"work": 1}).status_code == 409  # no approved baseline yet
    approve(instructor, s10, "s10", baseline())
    assert s10.put(url, params=p("s10"), json={"work": 1, "study_this": 9}).status_code == 422
    assert s10.put("/me/commitments/weeks/14", params=p("s10"), json={"work": 1}).status_code == 422
    assert s10.put("/me/commitments/weeks/1", params=p("s10"), json={"work": 1}).status_code == 422
    assert s10.put("/me/commitments/weeks/15", params=p("s10"), json={"work": 1}).status_code == 200
    assert s10.put(url, params=p("s10"), json={"work": 80, "childcare": 40}).status_code == 422
    assert s10.put(url, params=p("s10"), json={"activities": [{"type": "nope", "hours": 1}]}).status_code == 422


def test_an_update_before_the_effective_week_is_refused(app, instructor):
    s10 = client(app, "s10")
    approve(instructor, s10, "s10", baseline(), week=16)
    assert s10.put("/me/commitments/weeks/15", params=p("s10"), json={"work": 1}).status_code == 409


def test_the_instructor_reverses_an_update_and_the_week_falls_back(app, instructor):
    s10 = client(app, "s10")
    approve(instructor, s10, "s10", baseline(work=10))
    s10.put("/me/commitments/weeks/16", params=p("s10"), json={"work": 30})
    upd = s10.get("/me/commitments", params=p("s10")).json()["weeklyUpdates"][0]
    assert s10.post(f"{C1}/commitments/weekly-updates/{upd['id']}/reverse").status_code == 403
    assert instructor.post(f"{C1}/commitments/weekly-updates/{upd['id']}/reverse").status_code == 200
    assert week(s10, "s10", 16)["source"] == "baseline" and week(s10, "s10", 16)["hours"]["work"] == 10


# Distributions


def _dist(c, week_no=16):
    r = c.get(f"{C1}/distribution/time", params={"week": week_no})
    assert r.status_code == 200, r.text
    return r.json()


def test_distribution_counts_match_the_seeded_class(app, instructor):
    data = _dist(instructor)
    keys = [c["key"] for c in data["categories"]]
    assert keys == ["study_this", "study_other", "other_class_time", "work", "care", "activities"]
    labels = {c["key"]: [r["label"] for r in c["ranges"]] for c in data["categories"]}
    assert labels["study_this"] == ["0–9", "10–19", "20–29", "30+"]
    assert labels["work"] == ["0", "1–5", "6–15", "16+"]
    reported = 5  # the seeded baselines approved and in effect by week 16
    roster = len(app.state.ctx.db.list_students("c1"))
    assert data["not_reported"] == roster - reported
    for cat in data["categories"]:
        assert sum(r["count"] for r in cat["ranges"]) == reported
    study = next(c for c in data["categories"] if c["key"] == "study_this")
    assert study["ranges"][0]["count"] == reported  # every seeded plan is 6 hours
    assert not any(r["mine"] for c in data["categories"] for r in c["ranges"])
    assert data["you_reported"] is False


def test_students_without_an_approved_baseline_are_not_reported_never_zero(app, instructor):
    before = _dist(instructor)
    s10 = client(app, "s10")
    approve(instructor, s10, "s10", baseline(work=0), week=1)
    after = _dist(instructor)
    assert after["not_reported"] == before["not_reported"] - 1
    work = next(c for c in after["categories"] if c["key"] == "work")["ranges"][0]
    work_before = next(c for c in before["categories"] if c["key"] == "work")["ranges"][0]
    assert work["count"] == work_before["count"] + 1
    # before its effective week a baseline is also "not reported"
    approve(instructor, client(app, "s11"), "s11", baseline(), week=10)
    assert _dist(instructor, 9)["not_reported"] == after["not_reported"]
    assert _dist(instructor, 10)["not_reported"] == after["not_reported"] - 1


def test_a_student_sees_their_own_range_and_nothing_identifying(app, instructor, ada):
    data = _dist(ada)
    assert data["you_reported"] is True
    for cat in data["categories"]:
        assert sum(1 for r in cat["ranges"] if r["mine"]) == 1
    work = next(c for c in data["categories"] if c["key"] == "work")
    assert next(r for r in work["ranges"] if r["mine"])["label"] == "6–15"  # seeded work 12
    text = json.dumps(data)
    for forbidden in ("s01", "s02", "Amara", "volunteering", "BIO", "club_sport", "student_id", "display_name"):
        assert forbidden not in text
    assert set(data) == {"week", "categories", "not_reported", "you_reported"}
    assert set(instructor.get(f"{C1}/distribution/time").json()) == set(data)


def test_distribution_uses_weekly_updates_for_that_week(app, instructor):
    s10 = client(app, "s10")
    approve(instructor, s10, "s10", baseline(work=2))
    s10.put("/me/commitments/weeks/16", params=p("s10"), json={"work": 20})

    def mine_label(w):
        work = next(c for c in _dist(s10, w)["categories"] if c["key"] == "work")
        return next(r for r in work["ranges"] if r["mine"])["label"]

    assert mine_label(16) == "16+" and mine_label(15) == "1–5"


def test_distribution_access_and_week_checks(app, ada, anon, instructor):
    assert anon.get(f"{C1}/distribution/time").status_code == 401
    assert client(app, "t01").get(f"{C1}/distribution/time").status_code == 403
    assert instructor.get(f"{C1}/distribution/time", params={"week": 99}).status_code == 422
    assert instructor.get("/classes/nope/distribution/time").status_code == 404
    assert instructor.get(f"{C1}/distribution/time").json()["week"] == 16


# Change log


def test_the_log_records_role_message_and_filters_by_student(app, instructor, ada):
    s10 = client(app, "s10")
    approve(instructor, s10, "s10", baseline(), message="Welcome.")
    s10.put("/me/commitments/weeks/16", params=p("s10"), json={"work": 5})
    log = instructor.get(f"{C1}/commitments/change-log", params={"studentId": "s10"}).json()
    assert [(e["action"], e["actor_role"]) for e in log] == [
        ("weekly.set", "student"), ("baseline.approve", "instructor"), ("baseline.submit", "student")]
    approve_entry = log[1]
    assert approve_entry["new_values"]["message"] == "Welcome." and approve_entry["new_values"]["study_this_hours"] == 6
    assert log[0]["old_values"]["work_hours"] == 10 and "study_this_hours" not in log[0]["new_values"]
    assert all(e["student_id"] == "s10" for e in log)
    upd = s10.get("/me/commitments", params=p("s10")).json()["weeklyUpdates"][0]
    instructor.post(f"{C1}/commitments/weekly-updates/{upd['id']}/reverse")
    assert instructor.get(f"{C1}/commitments/change-log").json()[0]["action"] == "weekly.reverse"
    assert ada.get(f"{C1}/commitments/change-log").status_code == 403
    assert ada.get(f"{C1}/commitments/change-log", params={"studentId": "s01"}).status_code == 403


def test_rejection_message_is_logged(app, instructor):
    s10 = client(app, "s10")
    bid = put(s10, "s10", baseline()).json()["baseline"]["id"]
    instructor.post(f"{C1}/commitments/baselines/{bid}/decide", json={"decision": "rejected", "message": "No."})
    entry = instructor.get(f"{C1}/commitments/change-log").json()[0]
    assert entry["action"] == "baseline.reject" and entry["new_values"]["message"] == "No."


def test_old_databases_gain_the_new_columns(tmp_path):
    """A database made before #129 is upgraded in place and keeps its rows."""
    from sqlalchemy import create_engine, text

    from app.store import SqlAlchemyStore

    url = f"sqlite:///{tmp_path / 'old.db'}"
    engine = create_engine(url)
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE baselines (pk INTEGER PRIMARY KEY AUTOINCREMENT, id VARCHAR, class_id VARCHAR, "
                          "student_id VARCHAR, work_hours FLOAT, childcare_hours FLOAT, eldercare_hours FLOAT, "
                          "status VARCHAR, effective_from_week INTEGER, submitted_at VARCHAR, decided_by VARCHAR, "
                          "decided_at VARCHAR)"))
        conn.execute(text("INSERT INTO baselines (id, class_id, student_id, work_hours, childcare_hours, "
                          "eldercare_hours, status, effective_from_week, submitted_at) "
                          "VALUES ('c1-b1','c1','s01',5,0,0,'approved',1,'2025-01-01')"))
    engine.dispose()
    store = SqlAlchemyStore(database_url=url, class_ids=["c1"])
    [row] = store.list_baselines("c1")
    assert row["work_hours"] == 5 and row["activities"] == [] and row["study_this_hours"] == 0
    assert row["message"] is None


def test_a_weekly_update_counts_the_study_plan_carried_from_the_baseline(app, instructor):
    s10 = client(app, "s10")
    approve(instructor, s10, "s10", baseline(study_this=20, work=0))  # 3 class + 20 study + 15 + 30 = 68
    url = "/me/commitments/weeks/16"
    assert s10.put(url, params=p("s10"), json={"work": 40, "childcare": 12}).status_code == 200  # 120
    over = s10.put(url, params=p("s10"), json={"work": 40, "childcare": 12.5})
    assert over.status_code == 422 and "120.5" in over.json()["message"]


def test_validation_errors_are_plain_and_name_the_limit(instructor):
    r = instructor.patch(f"{C1}/commitments/settings", json={"credits": 11})
    assert r.status_code == 422
    body = r.json()
    assert body["message"] == "Credits can be at most 10."
    assert body["errors"] == [{"field": "credits", "message": "Credits can be at most 10."}]
    assert "loc" not in body["message"] and "type" not in body["message"]


def test_effective_week_error_is_plain(instructor):
    r = instructor.post(f"{C1}/commitments/baselines/none/decide", json={"decision": "approved", "effectiveFromWeek": 99})
    assert r.status_code == 422
    assert "effectiveFromWeek" not in r.json()["message"]
    assert r.json()["message"].startswith("Choose a week from 1 to")


def test_change_log_matches_the_frontend_fixture(app, instructor):
    """The Vitest change-log fixture is this exact response, so the frontend cannot test keys the API never sends.

    Regenerate it with `UPDATE_FIXTURES=1 uv run pytest -k frontend_fixture` from backend/.
    """
    import os
    from pathlib import Path

    fixture = Path(__file__).resolve().parents[2] / "frontend/src/test/fixtures/change-log.json"
    s10 = client(app, "s10")
    approve(instructor, s10, "s10", baseline(activities=[{"type": "club_sport", "hours": 2}]), message="Welcome.")
    s10.put("/me/commitments/weeks/16", params=p("s10"), json={"work": 5, "childcare": 6})
    upd = s10.get("/me/commitments", params=p("s10")).json()["weeklyUpdates"][0]
    instructor.post(f"{C1}/commitments/weekly-updates/{upd['id']}/reverse")
    log = instructor.get(f"{C1}/commitments/change-log", params={"studentId": "s10"}).json()
    if os.environ.get("UPDATE_FIXTURES"):
        fixture.write_text(json.dumps(log, indent=2) + "\n")
    assert json.loads(fixture.read_text()) == log


def test_a_student_reads_their_own_schedule_with_their_commitments(app):
    from tests.conftest import _client

    s = _client(app, "s01")
    sched = s.get("/me/commitments", params=p("s01")).json()["schedule"]
    assert 12 <= sched["credits"] <= 20
    assert sched["credits"] == sum(c["credits"] for c in sched["courses"])
    assert any(c["name"] == "PHYS 204 · Mechanics" for c in sched["courses"])


def test_apply_floors_raises_stored_zeros_to_the_carnegie_minimums():
    from app.commitments import apply_floors

    settings = {"credits": 3, "study_ratio": 2.0}
    stored = {"id": "b1", "student_id": "s1", "study_this_hours": 0, "study_other_hours": 0,
              "other_classes": [{"name": "Calc", "credits": 4, "class_time": 0}]}
    (row,), _ = apply_floors([stored], [], settings, None)
    assert row["study_this_hours"] == 6
    assert row["study_other_hours"] == 8
    assert row["other_classes"][0]["class_time"] == 4
    assert stored["study_this_hours"] == 0  # the stored row is left alone
