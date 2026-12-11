"""Class view and digest endpoints, against the toy seed at week 11 (issue #181)."""

import json
from collections import Counter

import pytest

from app.main import create_app
from app.store import SqlAlchemyStore
from app.toy_seed import build_toy
from conftest import _client

LEVELS = ["On track", "Check-in could help", "Support recommended", "Priority support"]


def rows(client, class_id="c1", week=11):
    r = client.get(f"/classes/{class_id}/students", params={"week": week})
    assert r.status_code == 200, r.text
    return {x["studentId"]: x for x in r.json()["students"]}


def test_hand_calculated_rows_c1(instructor):
    by_id = rows(instructor)
    assert len(by_id) == 24
    dara = by_id["s04"]
    assert (dara["displayName"], dara["score"], dara["scoreRange"]["label"]) == ("Dara Whitfield", 75.1, "70-79")
    assert dara["level"] == {"key": "support_recommended", "label": "Support recommended", "code": "-"}
    assert dara["focusArea"]["label"] == "Work handed in"
    assert dara["workload"] == {"hours": None, "band": "not_reported"} and dara["approval"] == "rejected"
    jonas = by_id["s10"]
    assert (jonas["score"], jonas["scoreRange"]["label"], jonas["level"]["label"]) == (55.8, "0-59", "Priority support")
    assert jonas["level"]["code"] == "- -" and jonas["focusArea"]["label"] == "Steady progress"
    ben = by_id["s02"]
    assert (ben["score"], ben["level"]["label"], ben["focusArea"]["label"]) == (87.6, "Support recommended",
                                                                                "Manageable workload")
    # 3 class + 6 study + 10 other class time + 20 other study (s02's 10 registrar credits) + 30 + 10 + 5 + 6
    assert ben["workload"] == {"hours": 90.0, "band": "needs_support"}
    kiara = by_id["s11"]
    assert (kiara["score"], kiara["level"]["label"], kiara["focusArea"]) == (94.0, "On track", None)
    amara = by_id["s01"]
    # 57 hours (3 + 6 + 9 other class time + 18 other study + 12 + 6 + 3) is could help: with a second could-help factor
    assert (amara["score"], amara["level"]["label"]) == (91.7, "Check-in could help")
    assert amara["workload"] == {"hours": 57.0, "band": "could_help"} and amara["approval"] == "approved"
    isla = by_id["s24"]
    assert (isla["level"]["label"], isla["focusArea"]["label"]) == ("Check-in could help", "Work handed in")
    assert by_id["s03"]["approval"] == "pending" and by_id["s10"]["approval"] == "none"


def test_forecast_is_a_label_never_a_number(instructor):
    row = rows(instructor)["s04"]
    assert row["forecast"]["state"] == "available" and row["forecast"]["label"].endswith("likely")
    assert rows(instructor, week=2)["s04"]["forecast"]["state"] == "unavailable"
    assert "projected" not in json.dumps(row)


def test_totals_c1_and_c2(instructor):
    c1 = list(rows(instructor, "c1").values())
    assert Counter(r["level"]["label"] for r in c1) == {
        "On track": 5, "Check-in could help": 12, "Support recommended": 4, "Priority support": 3}
    assert sorted(r["studentId"] for r in c1 if r["level"]["key"] == "priority_support") == ["s10", "s18", "s20"]
    assert Counter(r["focusArea"]["label"] if r["focusArea"] else None for r in c1) == {
        "Work handed in": 10, "Attendance": 1, "Steady progress": 1, "Manageable workload": 2, None: 10}
    assert next(r["studentId"] for r in c1 if r["focusArea"] and r["focusArea"]["key"] == "attendance") == "s19"
    c2 = list(rows(instructor, "c2").values())
    assert Counter(r["level"]["label"] for r in c2) == {
        "On track": 5, "Check-in could help": 10, "Support recommended": 5, "Priority support": 4}
    assert sorted(r["studentId"] for r in c2 if r["level"]["key"] == "priority_support") == ["t06", "t14", "t19", "t20"]
    assert Counter(r["focusArea"]["label"] if r["focusArea"] else None for r in c2) == {
        "Work handed in": 8, "Attendance": 5, "Steady progress": 2, "Manageable workload": 2, None: 7}
    assert {r["studentId"] for r in c2 if r["focusArea"] and r["focusArea"]["key"] == "steady_progress"} == {"t17", "t19"}


def test_roles_and_inputs(app, instructor, ada):
    url = "/classes/c1/students"
    assert ada.get(url).status_code == 403
    assert _client(app).get(url).status_code == 401
    assert _client(app, "instructor-i2").get(url).status_code == 403  # another instructor's class
    assert instructor.get("/classes/nope/students").status_code == 404
    for week in (0, 17):
        assert instructor.get(url, params={"week": week}).status_code == 422


def test_student_joined_later_is_listed_from_their_week(instructor):
    assert "s24" not in rows(instructor, week=3) and "s24" in rows(instructor, week=4)


def test_week_without_entries_has_no_score_or_level():
    toy = build_toy()
    toy.db.entries = [e for e in toy.db.entries if e.week_id != "w11"]
    store = SqlAlchemyStore(class_ids=["c1", "c2"], seed=toy.seed)
    client = _client(create_app(db=toy.db, store=store, frontend_dir=None), "i1")
    by_id = rows(client)
    assert len(by_id) == 24
    for row in by_id.values():
        assert row["score"] is None and row["level"] is None and row["focusArea"] is None
        assert row["movement"] is None


def digest(client, week=11):
    r = client.get("/staff/digest", params={"week": week})
    assert r.status_code == 200, r.text
    return {g["classId"]: g for g in r.json()["groups"]}


def by_status(group):
    out: dict[str, list] = {}
    for r in group["rows"]:
        out.setdefault(r["status"], []).append(r["studentId"])
    return out


def test_digest_week_11_against_week_10(instructor):
    groups = digest(instructor)
    c1, c2 = groups["c1"], groups["c2"]
    assert c1["header"] == "14 of 24 students have a focus area this week."
    assert c2["header"] == "17 of 24 students have a focus area this week."
    assert (c1["week"], c1["comparedWith"]) == (11, 10)
    s1 = by_status(c1)
    # s01 (57 hours, a second could-help factor) is above On track now; s07 (60 hours) never dropped to On track
    assert sorted(s1["new"]) == ["s01", "s09"] and "back_on_track" not in s1 and len(s1["still"]) == 17
    assert "s07" in s1["still"]
    s2 = by_status(c2)
    assert "new" not in s2 and len(s2["still"]) == 19 and {"t01", "t02", "t07"} <= set(s2["still"])
    assert s2["back_on_track"] == ["t24"]
    notes = {r["studentId"]: r["progressNote"] for r in c2["rows"] if r["status"] == "back_on_track"}
    assert notes == {"t24": "Back on track: work handed in now 81%."}
    assert all(r["notes"] >= 0 and r["referrals"] == 0 for r in c1["rows"])
    assert next(r for r in c1["rows"] if r["studentId"] == "s13")["notes"] == 2


def test_back_on_track_wording_never_reads_as_zero_weeks(instructor):
    texts = {r["progressNote"] for w in range(2, 17) for g in digest(instructor, w).values()
             for r in g["rows"] if r["status"] == "back_on_track"}
    assert texts and not any("0 weeks" in t or " now 0" in t for t in texts)
    assert "Back on track: weekly score no longer falling." in texts


def test_digest_order(instructor):
    group = digest(instructor)["c1"]
    ranks = [3 if r["status"] == "back_on_track" else 3 - LEVELS.index(r["level"]["label"]) for r in group["rows"]]
    assert ranks == sorted(ranks)
    assert group["rows"][0]["level"]["label"] == "Priority support"
    other = digest(instructor)["c2"]  # class 1 has no back-on-track row at week 11; class 2 has t24, which sorts last
    assert other["rows"][-1]["status"] == "back_on_track"
    scores = rows(instructor)
    for rank in set(ranks):
        names = [(scores[r["studentId"]]["score"], r["displayName"])
                 for r, k in zip(group["rows"], ranks, strict=True) if k == rank]
        assert names == sorted(names)


def test_digest_week_10_against_week_9(instructor):
    assert sorted(by_status(digest(instructor, 10)["c1"])["new"]) == ["s22"]  # s05 and s07 were already above On track in week 9


def test_digest_week_one_treats_everyone_above_on_track_as_new(instructor):
    group = digest(instructor, 1)["c1"]
    assert group["comparedWith"] is None
    assert group["rows"] and {r["status"] for r in group["rows"]} == {"new"}


def test_digest_empty_message():
    toy = build_toy()
    toy.db.entries = [e for e in toy.db.entries if e.week_id != "w11"]
    store = SqlAlchemyStore(class_ids=["c1", "c2"], seed=toy.seed)
    client = _client(create_app(db=toy.db, store=store, frontend_dir=None), "i1")
    group = digest(client)["c1"]
    assert group["rows"] == [] and group["message"] == "No students need a check-in this week"


@pytest.mark.parametrize("token", ["s01", "a3", None])
def test_digest_roles(app, token):
    client = _client(app, token)
    assert client.get("/staff/digest").status_code == (401 if token is None else 403)


def test_digest_week_out_of_range(instructor):
    assert instructor.get("/staff/digest", params={"week": 17}).status_code == 422


def test_removed_endpoints_are_gone(instructor):
    assert instructor.get("/instructor/digest").status_code == 404
    assert instructor.get("/classes/c1/students/s01/risk").status_code == 404
    assert instructor.get("/classes/c1/risk-settings").status_code in (404, 405)
    assert instructor.get("/me/standing", params={"classId": "c1", "studentId": "s01"}).status_code == 404
