"""The individual support report and notes with agreed goals (issue #180)."""

import pytest

from app import support as s
from tests.conftest import _client

REPORT = "/classes/c1/students/{}/support"
NOTES = "/classes/c1/students/{}/notes"


def report(client, sid, week=11):
    r = client.get(REPORT.format(sid), params={"week": week})
    assert r.status_code == 200, r.text
    return r.json()


def factor(rep, key):
    return next(f for f in rep["factors"] if f["key"] == key)


# Hand calculations from the toy seed, week 11 (work handed in 39 of 55 = 70.9%, attendance 22 of 33 = 66.7%).
EXPECTED = {
    "s04": ("Support recommended", "Work handed in",
            "Hand in the next 10 homework tasks to move work handed in toward 80%.",
            "Attendance back to 70% would move this to Check-in could help"),
    "s10": ("Priority support", "Steady progress", "Aim to beat last week's score of 50.4 this week.",
            "More than one change is needed"),
    "s02": ("Support recommended", "Manageable workload",
            "Talk with your instructor about bringing your week under 50 hours.",
            "Work handed in back to 80% would move this to Check-in could help"),
    "s11": ("On track", None, None, None),
}


@pytest.mark.parametrize("sid", list(EXPECTED))
def test_hand_calculated_reports(instructor, sid):
    level, focus, goal, move = EXPECTED[sid]
    rep = report(instructor, sid)
    assert rep["level"]["label"] == level
    assert (rep["focusArea"] or {}).get("label") == focus and (rep["focusArea"] or {}).get("goal") == goal
    assert rep["focusText"] == (focus or "No focus area: all on track")
    assert rep["moveUp"] == move
    assert rep["referrals"] == [] and rep["week"] == 11


def test_factor_values_and_baseline_line(instructor):
    dara = report(instructor, "s04")
    assert (factor(dara, "work_submitted")["value"], factor(dara, "attendance")["value"]) == (70.9, 66.7)
    assert factor(dara, "participation")["value"] == 87.9 and factor(dara, "participation")["band"] == "on_track"
    assert factor(dara, "attendance")["baseline"] == "Attendance: needs support · 7 of 24 students"
    assert factor(dara, "manageable_workload")["band"] == "not_reported"
    assert len(dara["factors"]) == 7 and all(f["recent"] for f in dara["factors"])
    assert [r["week"] for r in factor(dara, "attendance")["recent"]] == [6, 7, 8, 9, 10, 11]
    jonas = report(instructor, "s10")
    assert [factor(jonas, k)["value"] for k in ("work_submitted", "attendance", "participation")] == [69.1, 51.5, 44.8]
    ben = report(instructor, "s02")
    assert (factor(ben, "work_submitted")["value"], factor(ben, "attendance")["value"]) == (76.4, 100.0)
    assert factor(ben, "manageable_workload")["value"] == 90.0  # 72 plus the 18 hours of other classes
    assert report(instructor, "s11")["moveUp"] is None


def test_context_history_and_legend(instructor):
    ben = report(instructor, "s02")
    ctx = ben["context"]
    assert ctx["reported"] and ctx["totalHours"] == 90.0
    assert {"key": "work", "label": "Work", "hours": 30.0} in ctx["categories"]
    assert ctx["activities"][0]["label"] == "Club sport" and ctx["otherClasses"][0]["credits"] == 4
    assert ctx["studyPlan"]["thisMinimum"] == 6.0
    dara = report(instructor, "s04")["context"]  # no approved baseline
    assert dara["reported"] is False and dara["categories"] == [] and dara["studyPlan"] is None
    assert [h["week"] for h in ben["history"]] == list(range(1, 12))
    assert ben["history"][-1]["focusArea"] == "Manageable workload"
    assert len(ben["legend"]) == 7 and all(row["text"] for row in ben["legend"])
    assert ben["forecast"]["state"] in ("available", "unavailable", "final")


def test_week_default_and_bounds(instructor):
    default = instructor.get(REPORT.format("s04")).json()["week"]
    assert default == 16
    assert instructor.get(REPORT.format("s04"), params={"week": default + 1}).status_code == 422
    assert instructor.get(REPORT.format("s04"), params={"week": 0}).status_code == 422
    assert instructor.get(REPORT.format("s24"), params={"week": 3}).status_code == 422  # joined in week 4
    assert instructor.get(REPORT.format("s24"), params={"week": 4}).status_code == 200


def test_report_access(anon, ada, instructor, app):
    assert anon.get(REPORT.format("s04")).status_code == 401
    assert ada.get(REPORT.format("s01")).status_code == 403  # a student's own report too
    assert _client(app, "instructor-i2").get(REPORT.format("s04")).status_code == 403
    assert instructor.get("/classes/nope/students/s04/support").status_code == 404
    assert instructor.get(REPORT.format("zzz")).status_code == 404


def test_seed_notes_show_newest_first_with_role(instructor):
    notes = report(instructor, "s13")["notes"]
    assert [n["id"] for n in notes] == ["n2", "n1"]
    assert all(n["authorRole"] == "instructor" and n["goalAgreed"] is None and n["authorName"] for n in notes)
    assert report(instructor, "s04")["notes"] == []


def test_add_note_validation_boundaries(instructor, anon, ada, app):
    url = NOTES.format("s04")
    ok = instructor.post(url, json={"body": "  Talked after class  ", "goalAgreed": "x" * 140})
    assert ok.status_code == 201
    note = ok.json()
    assert note["body"] == "Talked after class" and note["authorRole"] == "instructor" and note["authorId"] == "i1"
    assert note["goalMetAt"] is None and len(note["goalAgreed"]) == 140
    assert instructor.post(url, json={"body": "x", "goalAgreed": "x" * 141}).status_code == 422
    assert instructor.post(url, json={"body": "   "}).status_code == 422
    assert instructor.post(url, json={"body": ""}).status_code == 422
    assert instructor.post(url, json={"body": "x" * 1000}).status_code == 201
    assert instructor.post(url, json={"body": "x" * 1001}).status_code == 422
    blank_goal = instructor.post(url, json={"body": "y", "goalAgreed": "   "}).json()
    assert blank_goal["goalAgreed"] is None
    assert instructor.post(NOTES.format("zzz"), json={"body": "x"}).status_code == 404
    assert anon.post(url, json={"body": "x"}).status_code == 401
    assert ada.post(url, json={"body": "x"}).status_code == 403
    assert _client(app, "instructor-i2").post(url, json={"body": "x"}).status_code == 403
    assert len(report(instructor, "s04")["notes"]) == 3  # the three that were accepted
    assert report(instructor, "s04")["notes"][0]["body"] == "y"


def test_mark_goal_met_rules(instructor, anon, ada, app):
    with_goal = instructor.post(NOTES.format("s04"), json={"body": "Plan", "goalAgreed": "Hand in 2 tasks"}).json()
    no_goal = instructor.post(NOTES.format("s04"), json={"body": "Chat"}).json()
    url = NOTES.format("s04") + "/{}"
    assert instructor.patch(url.format(no_goal["id"]), json={"goalMet": True}).status_code == 409
    assert instructor.patch(url.format("n999"), json={"goalMet": True}).status_code == 404
    assert instructor.patch(NOTES.format("s05") + f"/{with_goal['id']}", json={"goalMet": True}).status_code == 404
    assert instructor.patch(url.format(with_goal["id"]), json={"goalMet": False}).status_code == 422
    assert anon.patch(url.format(with_goal["id"]), json={"goalMet": True}).status_code == 401
    assert ada.patch(url.format(with_goal["id"]), json={"goalMet": True}).status_code == 403
    assert _client(app, "instructor-i2").patch(url.format(with_goal["id"]), json={"goalMet": True}).status_code == 403
    met = instructor.patch(url.format(with_goal["id"]), json={"goalMet": True})
    assert met.status_code == 200 and met.json()["goalMetAt"]
    assert instructor.patch(url.format(with_goal["id"]), json={"goalMet": True}).status_code == 409
    shown = next(n for n in report(instructor, "s04")["notes"] if n["id"] == with_goal["id"])
    assert shown["goalMetAt"] == met.json()["goalMetAt"]


def test_only_the_author_can_mark_a_goal_met(app, instructor):
    """A note written by another instructor of the same class (seeded by hand) is the author's alone."""
    from app.deps import get_ctx

    store = get_ctx().store
    other = store.add_note(class_id="c1", student_id="s04", author_id="i2", author_role="instructor",
                           body="x", goal_agreed="g", week_id="w11", at="2026-01-01T00:00:00+00:00")
    r = instructor.patch(NOTES.format("s04") + f"/{other['id']}", json={"goalMet": True})
    assert r.status_code == 403


def test_change_log_rows_never_hold_note_text(instructor):
    note = instructor.post(NOTES.format("s04"), json={"body": "Secret words", "goalAgreed": "Secret goal"}).json()
    instructor.patch(NOTES.format("s04") + f"/{note['id']}", json={"goalMet": True})
    log = instructor.get("/classes/c1/commitments/change-log", params={"studentId": "s04"}).json()
    assert [e["action"] for e in log[:2]] == ["note.goal_met", "note.add"]
    assert all(e["actor_role"] == "instructor" and e["actor_id"] == "i1" for e in log[:2])
    assert "Secret" not in str(log)


def test_notes_never_reach_a_student(app, instructor):
    instructor.post(NOTES.format("s13"), json={"body": "Private outreach text", "goalAgreed": "Private goal"})
    student = _client(app, "s13")
    paths = ["/me", "/me/commitments?classId=c1&studentId=s13", "/classes/c1/students/s13/progress?week=11",
             "/classes/c1/progress?studentId=s13&week=11", "/me/progress?classId=c1&studentId=s13&week=11"]
    openapi = app.openapi()["paths"]
    mine = [p for p in openapi if p.startswith("/me") and "get" in openapi[p] and "{" not in p]
    for path in [*paths, *mine]:
        r = student.get(path.split("?")[0], params=dict(p.split("=") for p in path.split("?")[1].split("&"))
                        if "?" in path else None)
        text = r.text
        assert "Private outreach" not in text and "Private goal" not in text and "Emailed 3 Nov" not in text, path
        assert '"notes"' not in text and "goalAgreed" not in text, path


def test_digest_and_class_notes_count_new_notes(instructor):
    def count():
        rows = instructor.get("/staff/digest", params={"week": 11}).json()["groups"][0]["rows"]
        return next(r["notes"] for r in rows if r["studentId"] == "s13")

    before = count()
    instructor.post(NOTES.format("s13"), json={"body": "More"})
    assert count() == before + 1


def test_move_up_cases():
    def fs(**bands):
        base = {k: "on_track" for k in s.FACTOR_ORDER}
        base.update(bands)
        return [s.Factor(k, k, "", b, "", 1, "", s.Fraction(1, 10) if b == "needs_support" else None)
                for k, b in base.items()]

    assert s.move_up(fs()) is None
    assert s.move_up(fs(attendance="needs_support")) == "attendance back to 70% would move this to On track"
    assert s.move_up(fs(attendance="could_help", participation="could_help")) == (
        "attendance back to 85% would move this to On track")
    # Equal depths go to the 9.1 order: work handed in before attendance.
    assert s.move_up(fs(attendance="needs_support", work_submitted="needs_support",
                        participation="needs_support")) == (
        "work_submitted back to 80% would move this to Support recommended")
    assert s.move_up(fs(attendance="needs_support", work_submitted="needs_support", participation="needs_support",
                        steady_progress="needs_support")) == s.MORE_THAN_ONE_CHANGE


# ---- Term schedules: every demo student carries 12 to 20 credits, this class included ----

def test_every_student_has_a_schedule_of_12_to_20_credits(instructor):
    ids = [f"s{i:02d}" for i in range(1, 25)]
    for sid in ids:
        sched = report(instructor, sid, week=16)["context"]["schedule"]
        assert sched is not None, sid
        assert 12 <= sched["credits"] <= 20, (sid, sched["credits"])
        assert sched["credits"] == sum(c["credits"] for c in sched["courses"])
        names = [c["name"] for c in sched["courses"]]
        assert len(names) == len(set(names)), (sid, names)
        assert all(c["credits"] >= 1 for c in sched["courses"])
        assert "PHYS 204 · Mechanics" in names


def test_the_schedule_shows_without_an_approved_baseline(instructor):
    rep = report(instructor, "s20")
    assert rep["context"]["reported"] is False
    assert rep["context"]["schedule"]["credits"] >= 12


def test_the_second_class_schedules_are_in_range():
    from app.toy_seed import build_students

    for student in build_students("c2"):
        assert 12 <= sum(c.credits for c in student.schedule) <= 20
