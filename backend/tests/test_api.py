"""Functional tests for the spec endpoints."""


from fastapi.testclient import TestClient


def approx(a, b, eps=1e-6):
    return abs(a - b) <= eps


def test_auth_required(anon):
    assert anon.get("/classes").status_code == 401
    assert anon.get("/classes/c1/bootstrap").status_code == 401


def test_login_options_are_public(anon):
    r = anon.get("/login/options")
    assert r.status_code == 200
    classes = r.json()["classes"]
    assert {c["id"] for c in classes} == {"c1", "c2"}
    c1 = next(c for c in classes if c["id"] == "c1")
    assert c1["instructor_id"] == "i1" and len(c1["students"]) == 24
    assert {"id": "s01", "display_name": "Amara Okonkwo"} in c1["students"]


def test_list_classes(instructor):
    r = instructor.get("/classes")
    assert r.status_code == 200
    classes = r.json()
    assert len(classes) == 2 and all(c["instructor_id"] == "i1" for c in classes)


def test_list_classes_forbids_other_instructor(instructor):
    r = instructor.get("/classes", params={"instructor_id": "i2"})
    assert r.status_code == 403


def test_student_cannot_list_classes(ada):
    assert ada.get("/classes").status_code == 403


def test_bootstrap_shape(instructor):
    boot = instructor.get("/classes/c1/bootstrap").json()
    assert len(boot["weeks"]) == 16 and len(boot["criteria"]) == 5
    assert round(sum(boot["weights"].values())) == 100
    assert boot["source"]["demo"] is True
    assert set(boot) == {"klass", "classes", "weeks", "criteria", "weights", "defaultWeights", "accounts",
                         "weeksWithData", "latestCompleteWeekId", "source", "lastUpdated", "issues"}
    assert boot["latestCompleteWeekId"] is not None


def test_commitments(instructor, ada):
    own = ada.get("/me/commitments", params={"classId": "c1", "studentId": "s01"}).json()
    assert len(own["byWeek"]) == 16
    assert {k: own["byWeek"][0]["hours"][k] for k in ("work", "childcare", "eldercare")} == {
        "work": 12, "childcare": 6, "eldercare": 0}
    assert own["byWeek"][0]["source"] == "baseline"
    assert set(own["byWeek"][0]) == {"week_number", "hours", "source", "total", "band"}
    assert ada.get("/me/commitments", params={"classId": "c1", "studentId": "s02"}).status_code == 403
    full = instructor.get("/me/commitments", params={"classId": "c1", "studentId": "s02"}).json()
    assert full["studentId"] == "s02"


def test_baseline_submission_is_neutral_until_approved(app, instructor):
    liam = TestClient(app)
    liam.headers.update({"Authorization": "Bearer s10"})

    before = liam.get("/me/commitments", params={"classId": "c1", "studentId": "s10"}).json()
    assert before["baseline"] is None and before["activeBaseline"] is None
    assert set(before["editableWeeks"]) == {15, 16}

    r = liam.put("/me/commitments/baseline", params={"classId": "c1", "studentId": "s10"},
                json={"work": 10, "childcare": 2, "eldercare": 0, "study_this": 6})
    assert r.status_code == 200
    comm = r.json()
    assert comm["baseline"]["status"] == "pending"
    assert comm["activeBaseline"] is None
    assert comm["byWeek"][-1]["hours"]["work"] == 0 and comm["byWeek"][-1]["total"] is None
    assert comm["byWeek"][-1]["source"] == "none"

    pending = instructor.get("/classes/c1/commitments/pending").json()
    entry = next(p for p in pending if p["student_id"] == "s10")
    assert entry["display_name"]
    baseline_id = entry["baseline"]["id"]

    decided = instructor.post(f"/classes/c1/commitments/baselines/{baseline_id}/decide",
                              json={"decision": "approved"})
    assert decided.status_code == 200
    assert decided.json()["status"] == "approved"
    assert decided.json()["effective_from_week"] == 16

    after = liam.get("/me/commitments", params={"classId": "c1", "studentId": "s10"}).json()
    assert after["activeBaseline"]["status"] == "approved"
    assert after["byWeek"][-1]["hours"]["work"] == 10 and after["byWeek"][-1]["hours"]["childcare"] == 2

    # a second decision on the same (now-approved) baseline is a conflict
    assert instructor.post(f"/classes/c1/commitments/baselines/{baseline_id}/decide",
                           json={"decision": "approved"}).status_code == 409


def test_baseline_rejection_and_ownership(app, instructor):
    mira = TestClient(app)
    mira.headers.update({"Authorization": "Bearer s13"})

    mira.put("/me/commitments/baseline", params={"classId": "c1", "studentId": "s13"},
             json={"work": 5, "childcare": 0, "eldercare": 0, "study_this": 6})
    baseline_id = instructor.get("/classes/c1/commitments/pending").json()
    baseline_id = next(p["baseline"]["id"] for p in baseline_id if p["student_id"] == "s13")

    rejected = instructor.post(f"/classes/c1/commitments/baselines/{baseline_id}/decide",
                               json={"decision": "rejected"})
    assert rejected.status_code == 200 and rejected.json()["status"] == "rejected"

    comm = mira.get("/me/commitments", params={"classId": "c1", "studentId": "s13"}).json()
    assert comm["baseline"]["status"] == "rejected" and comm["activeBaseline"] is None

    # only the owning student may submit or edit their own commitments
    assert instructor.put("/me/commitments/baseline", params={"classId": "c1", "studentId": "s13"},
                          json={"work": 1, "childcare": 0, "eldercare": 0, "study_this": 6}).status_code == 403
    other = TestClient(app)
    other.headers.update({"Authorization": "Bearer s14"})
    assert other.put("/me/commitments/baseline", params={"classId": "c1", "studentId": "s13"},
                     json={"work": 1, "childcare": 0, "eldercare": 0, "study_this": 6}).status_code == 403


def test_commitment_hours_validation(ada):
    over_total = ada.put("/me/commitments/baseline", params={"classId": "c1", "studentId": "s01"},
                         json={"work": 80, "childcare": 40, "eldercare": 1, "study_this": 6})
    assert over_total.status_code == 422
    bad_step = ada.put("/me/commitments/baseline", params={"classId": "c1", "studentId": "s01"},
                       json={"work": 10.25, "childcare": 0, "eldercare": 0})
    assert bad_step.status_code == 422
    out_of_range = ada.put("/me/commitments/baseline", params={"classId": "c1", "studentId": "s01"},
                           json={"work": 81, "childcare": 0, "eldercare": 0})
    assert out_of_range.status_code == 422


def test_weekly_update_edit_window_and_reversal(instructor, ben):
    assert ben.put("/me/commitments/weeks/1", params={"classId": "c1", "studentId": "s02"},
                   json={"work": 3, "childcare": 0, "eldercare": 0}).status_code == 422

    r = ben.put("/me/commitments/weeks/16", params={"classId": "c1", "studentId": "s02"},
               json={"work": 3, "childcare": 0, "eldercare": 0})
    assert r.status_code == 200
    comm = r.json()
    week16 = next(w for w in comm["weeklyUpdates"] if w["week_number"] == 16)
    assert week16["work_hours"] == 3 and week16["reversed_at"] is None
    assert comm["byWeek"][-1]["source"] == "weekly"

    reversed_ = instructor.post(f"/classes/c1/commitments/weekly-updates/{week16['id']}/reverse")
    assert reversed_.status_code == 200
    assert reversed_.json()["reversed_at"] is not None
    assert instructor.post(f"/classes/c1/commitments/weekly-updates/{week16['id']}/reverse").status_code == 409

    after = ben.get("/me/commitments", params={"classId": "c1", "studentId": "s02"}).json()
    assert after["byWeek"][-1]["source"] == "baseline"


def test_notes(instructor, ada):
    note = instructor.post("/classes/c1/students/s13/notes", json={"body": "  Called home 22 Sep  "}).json()
    assert note["body"] == "Called home 22 Sep"
    assert instructor.post("/classes/c1/students/s13/notes", json={"body": "   "}).status_code == 400
    assert ada.post("/classes/c1/students/s13/notes", json={"body": "x"}).status_code == 403


def test_settings_per_class(instructor):
    instructor.put("/classes/c1/settings", json={"weights": {"homework": 50, "attendance": 10, "participation": 10, "project": 20, "quizzes": 10}})
    a = instructor.get("/classes/c1/bootstrap").json()
    b = instructor.get("/classes/c2/bootstrap").json()
    assert round(a["weights"]["homework"]) == 50
    assert round(b["weights"]["homework"]) != 50


def test_settings_ignore_unknown_fields(instructor):
    """Only criterion weights are saved: any other field is ignored, never stored."""
    before = instructor.get("/classes/c1/bootstrap").json()
    res = instructor.put("/classes/c1/settings", json={"multiplier": 3, "limit": 2, "order": ["quizzes"]})
    assert res.status_code == 200
    assert set(res.json()) == {"weights", "bands"}
    assert instructor.get("/classes/c1/bootstrap").json()["weights"] == before["weights"]


def test_refresh_cooldown_and_status(instructor):
    assert instructor.post("/classes/c1/refresh").status_code == 200
    assert instructor.post("/classes/c1/refresh").status_code == 429
    status = instructor.get("/classes/c1/status").json()
    assert status["lastUpdated"] is not None and "source" in status


def test_stale_on_source_failure(app, instructor, clock):
    instructor.get("/classes/c1/bootstrap")
    app.state.ctx.db.fail = True
    try:
        clock.advance(61)
        # Served from the stale cache while the source is down.
        assert instructor.get("/me/commitments", params={"classId": "c1", "studentId": "s02"}).status_code == 200
        assert instructor.get("/classes/c1/status").json()["stale"] is True
    finally:
        app.state.ctx.db.fail = False


def test_me_requires_a_token(anon):
    assert anon.get("/me").status_code == 401


def test_me_for_the_instructor(instructor):
    body = instructor.get("/me").json()
    assert body == {"role": "instructor", "displayName": "Demo instructor", "classIds": ["c1", "c2"]}


def test_me_for_a_student(ada):
    body = ada.get("/me").json()
    assert body["role"] == "student"
    assert body["studentId"] == "s01"
    assert body["classIds"] == ["c1"]
    assert body["displayName"]


def test_me_for_a_student_in_the_second_class(app):
    from tests.conftest import _client

    body = _client(app, "t01").get("/me").json()
    assert body["classIds"] == ["c2"]


def test_me_rejects_an_unknown_code(app):
    from tests.conftest import _client

    assert _client(app, "nonsense").get("/me").status_code == 401
    assert _client(app, "s99").get("/me").status_code == 401
