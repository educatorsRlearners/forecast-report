"""Resources, referrals, My focus and the show_focus switch (issue #179), against the toy seed."""

import json

import pytest

from app import resources, support
from app.db_models import ReferralRow, ResourceRow
from conftest import _client


def ids(*keys, cls="c1"):
    return {f"{cls}-r-{k}" for k in keys}


STUDY_HABITS = ("study_groups", "tutoring", "academic_coaching", "time_management_coaching")
CARE = ("campus_childcare", "childcare_subsidies", "student_parent_group")
WORKING = ("financial_aid", "emergency_funds", "on_campus_jobs")
ATTENDANCE_SET = ("academic_advising", "dean_of_students", "health_services")


def mine(client):
    r = client.get("/me/resources")
    assert r.status_code == 200, r.text
    return r.json()


def suggested_ids(body):
    return {x["id"] for g in body["suggestedForYou"] for x in g["resources"]}


# Expected sets are worked out by hand from spec 10.2, the seed data and week-16 factor values worked
# from the raw entries (not from support.py), as recorded on issue #179.


def test_amara_s01_has_several_triggers(ada):
    # Work handed in 93.8% (could help), steady progress fell 2 weeks (could help); childcare 6 h and work 12 h.
    # Manageable workload is could help too: 57 h with the 9 registrar credits of other classes (adds advising).
    assert suggested_ids(mine(ada)) == ids(*CARE, *WORKING, *STUDY_HABITS, "counselling", "academic_advising")


def test_s03_factor_triggers_only(app):
    # Cleo: baseline pending, so no commitment triggers. Work handed in 55% (needs support), attendance 70.8%,
    # participation 67.9% and term score 61 (could help).
    body = mine(_client(app, "s03"))
    assert suggested_ids(body) == ids(*STUDY_HABITS, "maths_centre", "writing_centre", "office_hours",
                                      *ATTENDANCE_SET, "public_speaking")


def test_s09_has_no_suggestions(app):
    # Imani: no baseline and every factor on track.
    assert mine(_client(app, "s09"))["suggestedForYou"] == []


def test_s07_commitments_and_one_factor(app):
    # Greta: work handed in 88.8% (could help). Eldercare 2 h and work 10 h in the baseline; no childcare.
    # Manageable workload needs support at exactly 60 h (13 registrar credits of other classes): adds advising.
    body = mine(_client(app, "s07"))
    assert suggested_ids(body) == ids("caregiver_support", "counselling", *WORKING, *STUDY_HABITS, "academic_advising")


def test_headings_are_neutral_and_fixed(ada):
    headings = [g["heading"] for g in mine(ada)["suggestedForYou"]]
    assert headings[0] == "Resources for students with caring responsibilities"
    assert set(headings) <= {h for h, _ in resources.TRIGGERS.values()}


def test_no_factor_names_levels_or_keys_anywhere_in_the_response(app):
    banned = [k for k in support.FACTOR_ORDER] + [label for _, label, _ in support.FACTORS] \
        + [opp for _, _, opp in support.FACTORS] + list(support.LEVEL_LABELS.values()) \
        + list(support.LEVEL_KEYS) + ["needs_support", "could_help", "trigger", "band"]
    for token in ("s01", "s02", "s03", "s10", "t05"):
        text = json.dumps(mine(_client(app, token))).lower()
        for word in banned:
            assert word.lower() not in text, (token, word)


def test_directory_covers_every_required_category(ada):
    keys = {r["id"].split("-r-")[1] for r in mine(ada)["directory"]}
    assert set(resources.ALWAYS_IN_DIRECTORY) <= keys
    assert {r["category"] for r in mine(ada)["directory"]} == set(resources.CATEGORIES)
    for r in mine(ada)["directory"]:
        assert r["name"] and r["description"] and (r["contact"] or r["link"])


def test_every_trigger_maps_to_a_visible_resource_in_every_class(app):
    store = app.state.ctx.store
    for class_id in ("c1", "c2"):
        visible = {r["key"] for r in store.list_resources(class_id) if resources.is_visible(r)}
        for trigger in (*resources.FACTOR_TRIGGERS, *resources.COMMITMENT_TRIGGERS):
            _, keys = resources.TRIGGERS[trigger]
            assert set(keys) & visible, (class_id, trigger)
    assert "records_complete" not in resources.TRIGGERS


def test_a_class_never_sees_another_classes_resources(app):
    for token, prefix in (("s01", "c1-"), ("t01", "c2-")):
        body = mine(_client(app, token))
        assert all(r["id"].startswith(prefix) for r in body["directory"])
        assert all(i.startswith(prefix) for i in suggested_ids(body))


def test_placeholder_disabled_and_empty_resources_never_reach_a_student(app, instructor):
    store = app.state.ctx.store
    base = {"class_id": "c1", "category": "Academic support", "description": "x", "location": "", "link": "",
            "hours": "", "cost": "", "audience": "", "enabled": True, "is_placeholder": False}
    extra = [
        dict(base, id="c1-r-zz-placeholder", key="tutoring", name="Placeholder tutor", contact="ph@campus.example",
             is_placeholder=True),
        dict(base, id="c1-r-zz-disabled", key="tutoring", name="Switched off tutor", contact="off@campus.example",
             enabled=False),
        dict(base, id="c1-r-zz-nocontact", key="tutoring", name="No contact tutor", contact=""),
    ]
    with store._session() as session:
        for e in extra:
            session.add(ResourceRow(**e))
        for e in extra:  # the instructor may have referred these before they were switched off
            session.add(ReferralRow(id=f"c1-ref-x-{e['id']}", class_id="c1", student_id="s03",
                                    instructor_id="i1", resource_id=e["id"], message=None, created_at="2026-01-01"))
        session.commit()
    body = mine(_client(app, "s03"))
    everything = json.dumps(body)
    for e in extra:
        assert e["id"] not in everything and e["name"] not in everything
    assert "c1-r-tutoring" in suggested_ids(body)
    # and the instructor cannot refer to them
    for e in extra:
        r = instructor.post("/classes/c1/students/s03/referrals", json={"resource_ids": [e["id"]]})
        assert r.status_code == 422


def test_resources_are_student_only(instructor, anon):
    assert instructor.get("/me/resources").status_code == 403
    assert anon.get("/me/resources").status_code == 401


# --- referrals -------------------------------------------------------------------------------------


def refer(instructor, student="s03", rids=("c1-r-tutoring",), message="Try this", cls="c1"):
    return instructor.post(f"/classes/{cls}/students/{student}/referrals",
                           json={"resource_ids": list(rids), "message": message})


def test_referral_flow_and_privacy(app, instructor):
    r = refer(instructor, rids=["c1-r-library", "c1-r-it_help"], message="  Both are useful  ")
    assert r.status_code == 201
    body = r.json()
    assert [x["resource"]["id"] for x in body] == ["c1-r-library", "c1-r-it_help"]
    assert {x["message"] for x in body} == {"Both are useful"}
    mine_s03 = mine(_client(app, "s03"))
    assert [x["id"] for x in mine_s03["suggestedByInstructor"]] == ["c1-r-it_help", "c1-r-library"]
    assert all(x["message"] == "Both are useful" for x in mine_s03["suggestedByInstructor"])
    other = mine(_client(app, "s04"))
    assert other["suggestedByInstructor"] == []
    assert "Both are useful" not in json.dumps(other)


def test_referral_is_not_repeated_in_suggested_for_you_and_repeats_show_once(app, instructor):
    refer(instructor, rids=["c1-r-tutoring"], message="first")
    refer(instructor, rids=["c1-r-tutoring"], message="second")
    body = mine(_client(app, "s03"))
    assert [(x["id"], x["message"]) for x in body["suggestedByInstructor"]] == [("c1-r-tutoring", "second")]
    assert "c1-r-tutoring" not in suggested_ids(body)


def test_referral_validation(instructor):
    assert refer(instructor, rids=[]).status_code == 422
    assert refer(instructor, rids=["c2-r-tutoring"]).status_code == 422
    assert refer(instructor, rids=["nope"]).status_code == 422
    assert refer(instructor, message="x" * 501).status_code == 422
    assert refer(instructor, message="x" * 500).status_code == 201
    assert refer(instructor, student="t01").status_code == 422
    blank = refer(instructor, message="   ")
    assert blank.status_code == 201 and blank.json()[0]["message"] is None


def test_referral_roles(app, instructor, ada):
    assert refer(ada, student="s01").status_code == 403
    assert ada.get("/classes/c1/students/s01/referrals").status_code == 403
    other = _client(app, "instructor-i2")
    assert refer(other).status_code == 403
    assert other.get("/classes/c1/students/s03/referrals").status_code == 403
    assert refer(instructor, cls="nope").status_code == 404


def test_support_report_and_digest_carry_referrals(instructor):
    assert instructor.get("/classes/c1/students/s03/support").json()["referrals"] == []
    refer(instructor, rids=["c1-r-library"], message="one")
    report = instructor.get("/classes/c1/students/s03/support").json()
    assert [(r["resource"]["name"], r["message"]) for r in report["referrals"]] == [("Library and research help", "one")]
    row = next(r for g in instructor.get("/staff/digest").json()["groups"] if g["classId"] == "c1"
               for r in g["rows"] if r["studentId"] == "s03")
    assert row["referrals"] == 1


def test_referral_list_newest_first_and_logged(app, instructor):
    refer(instructor, rids=["c1-r-library"], message="one")
    refer(instructor, rids=["c1-r-it_help"], message="two")
    rows = instructor.get("/classes/c1/students/s03/referrals").json()
    assert [r["message"] for r in rows] == ["two", "one"]
    assert rows[0]["resource"]["name"] == "IT help desk" and rows[0]["created_at"]
    log = instructor.get("/classes/c1/commitments/change-log", params={"studentId": "s03"}).json()
    entries = [e for e in log if e["action"] == "referral"]
    assert [e["new_values"] for e in entries] == [{"resource_ids": ["c1-r-it_help"], "message": "two"},
                                                  {"resource_ids": ["c1-r-library"], "message": "one"}]
    assert entries[0]["actor_id"] == "i1" and entries[0]["actor_role"] == "instructor"


# --- My focus and the switch -----------------------------------------------------------------------


def set_focus(instructor, value, cls="c1"):
    r = instructor.patch(f"/classes/{cls}/settings", json={"show_focus": value})
    assert r.status_code == 200, r.text
    return r.json()


def test_show_focus_default_off_and_response_is_only_enabled(app, instructor):
    assert instructor.get("/classes/c1/settings").json() == {"show_focus": False}
    assert _client(app, "s10").get("/me/focus").json() == {"enabled": False}


def test_show_focus_switch_roles_validation_and_log(app, instructor, ada):
    assert ada.patch("/classes/c1/settings", json={"show_focus": True}).status_code == 403
    assert ada.get("/classes/c1/settings").status_code == 403
    assert _client(app, "instructor-i2").patch("/classes/c1/settings", json={"show_focus": True}).status_code == 403
    assert instructor.patch("/classes/c1/settings", json={"show_focus": True, "scoreRanges": []}).status_code == 422
    assert instructor.patch("/classes/c1/settings", json={"show_focus": "maybe"}).status_code == 422
    assert set_focus(instructor, True) == {"show_focus": True}
    assert instructor.get("/classes/c2/settings").json() == {"show_focus": False}  # per class
    entry = instructor.get("/classes/c1/commitments/change-log").json()[0]
    assert (entry["action"], entry["new_values"], entry["actor_id"]) == ("settings.show_focus",
                                                                        {"show_focus": True}, "i1")


def test_my_focus_on(app, instructor):
    set_focus(instructor, True)
    body = _client(app, "s10").get("/me/focus", params={"week": 11}).json()
    # Jonas at week 11: steady progress is the focus area (spec 9.4 tie rule, hand-checked in issue #181).
    assert body["enabled"] is True and body["focus"]["label"] == "Steady progress"
    assert body["focus"]["goal"].startswith("Aim to beat last week's score of")
    assert "Records complete" in body["strengths"] and "Steady progress" not in body["strengths"]
    text = json.dumps(body).lower()
    for word in ("priority support", "support recommended", "check-in", "note", "referral", "class"):
        assert word not in text


def test_my_focus_none_when_all_on_track(app, instructor):
    set_focus(instructor, True)
    body = _client(app, "s09").get("/me/focus").json()
    assert "focus" not in body and "Attendance" in body["strengths"]


def test_could_help_is_never_a_focus_area(app, instructor):
    set_focus(instructor, True)
    body = _client(app, "s11").get("/me/focus").json()  # work handed in is could help only
    assert "focus" not in body and "Work handed in" not in body["strengths"]


def test_goal_met_shows_once(app, instructor):
    set_focus(instructor, True)
    s19 = _client(app, "s19")
    first = s19.get("/me/focus", params={"week": 9}).json()
    assert first["goalMetAcknowledgement"] == {"factor": "attendance",
                                               "text": "Goal met: attendance is back above 70%."}
    assert s19.get("/me/focus", params={"week": 9}).json()["goalMetAcknowledgement"] == first[
        "goalMetAcknowledgement"]  # seeing it is not enough: the screen acknowledges it
    assert s19.post("/me/focus/acknowledge", params={"factor": "attendance", "week": 9}).status_code == 204
    assert "goalMetAcknowledgement" not in s19.get("/me/focus", params={"week": 9}).json()
    assert "goalMetAcknowledgement" not in _client(app, "s19").get("/me/focus", params={"week": 9}).json()
    assert s19.post("/me/focus/acknowledge", params={"factor": "bogus"}).status_code == 422


def test_focus_is_student_only_and_private(app, instructor):
    assert instructor.get("/me/focus").status_code == 403
    assert instructor.post("/me/focus/acknowledge", params={"factor": "attendance"}).status_code == 403
    set_focus(instructor, True)
    assert _client(app, "s04").get("/me/focus").json() != _client(app, "s09").get("/me/focus").json()


@pytest.mark.parametrize("week", [0, 17])
def test_focus_week_validation(app, week):
    assert _client(app, "s01").get("/me/focus", params={"week": week}).status_code == 422
