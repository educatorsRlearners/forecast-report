"""Pure commitment rules (spec §5, §6.2, §9.1). No I/O.

Hours dicts have the shape
``{work, childcare, eldercare, activities: [{type, hours}],
other_classes: [{name, credits, class_time}], study_this, study_other}``.
"""

from __future__ import annotations

from typing import Any

MAX_PLANNED_WEEK = 120.0
MAX_ACTIVITIES = 10
MAX_OTHER_CLASSES = 10
MAX_MESSAGE = 500

# Spec §9.1 default cut points for the workload band.
COULD_HELP_FROM = 50.0
NEEDS_SUPPORT_FROM = 60.0

DEFAULT_ACTIVITY_TYPES: list[dict[str, Any]] = [
    {"id": "university_team", "label": "University team", "hidden": False},
    {"id": "club_sport", "label": "Club sport", "hidden": False},
    {"id": "intramural_sport", "label": "Intramural sport", "hidden": False},
    {"id": "student_society", "label": "Student society or club", "hidden": False},
    {"id": "volunteering", "label": "Volunteering", "hidden": False},
    {"id": "arts_performance", "label": "Arts or performance", "hidden": False},
    {"id": "religious_community", "label": "Religious or community group", "hidden": False},
    {"id": "other", "label": "Other", "hidden": False},
]

DEFAULT_STUDY_RATIO = 2.0

# Statuses whose baseline once applied (a superseded one still covers earlier weeks).
_APPLIED = ("approved", "superseded")


def empty_hours() -> dict[str, Any]:
    return {"work": 0, "childcare": 0, "eldercare": 0, "activities": [], "other_classes": [],
            "study_this": 0, "study_other": 0}


def baseline_hours(row: dict) -> dict[str, Any]:
    """A stored baseline row as an hours dict."""
    return {
        "work": row.get("work_hours") or 0, "childcare": row.get("childcare_hours") or 0,
        "eldercare": row.get("eldercare_hours") or 0,
        "activities": [dict(a) for a in row.get("activities") or []],
        "other_classes": [dict(c) for c in row.get("other_classes") or []],
        "study_this": row.get("study_this_hours") or 0, "study_other": row.get("study_other_hours") or 0,
    }


def resolve_week(baselines: list[dict], updates: list[dict] | None, week_number: int) -> dict:
    """Which hours apply in a week: ``{hours, source}``.

    ``baselines`` are the student's rows in decision order. A week uses the
    latest-decided baseline whose effective week is on or before it, so a
    replaced baseline still covers the weeks before its replacement. A live
    weekly update replaces everything except the study plan.
    """
    applied = [b for b in baselines if b["status"] in _APPLIED and b.get("effective_from_week") is not None]
    chosen = None
    for b in applied:
        if b["effective_from_week"] <= week_number:
            chosen = b
    if chosen is None:
        return {"hours": empty_hours(), "source": "before-effective" if applied else "none"}
    hours = baseline_hours(chosen)
    update = next((u for u in updates or [] if u["week_number"] == week_number and not u.get("reversed_at")), None)
    if update is None:
        return {"hours": hours, "source": "baseline"}
    hours.update(work=update["work_hours"] or 0, childcare=update["childcare_hours"] or 0,
                 eldercare=update["eldercare_hours"] or 0,
                 activities=[dict(a) for a in update.get("activities") or []],
                 other_classes=[dict(c) for c in update.get("other_classes") or []])
    return {"hours": hours, "source": "weekly"}


def reported(source: str) -> bool:
    return source in ("baseline", "weekly")


def weekly_total(hours: dict, class_time: float | None) -> float:
    return (
        (class_time or 0) + hours["study_this"] + hours["study_other"]
        + sum(c["class_time"] for c in hours["other_classes"])
        + hours["work"] + hours["childcare"] + hours["eldercare"]
        + sum(a["hours"] for a in hours["activities"])
    )


def workload_band(total: float) -> str:
    if total >= NEEDS_SUPPORT_FROM:
        return "needs_support"
    if total >= COULD_HELP_FROM:
        return "could_help"
    return "on_track"


def minimums(hours: dict, ratio: float, credits: float) -> dict[str, float]:
    return {"this": ratio * credits, "other": ratio * sum(c["credits"] for c in hours["other_classes"])}


def _g(value: float) -> str:
    return f"{value:g}"


def _type_problems(hours: dict, settings: dict, extra_types: set[str]) -> list[str]:
    known = {t["id"] for t in settings["activity_types"]}
    allowed = {t["id"] for t in settings["activity_types"] if not t["hidden"]} | extra_types
    return [f"Unknown activity type '{a['type']}'. Choose a type from the list."
            for a in hours["activities"] if a["type"] not in known or a["type"] not in allowed]


def _total_problems(hours: dict, settings: dict) -> list[str]:
    total = weekly_total(hours, settings["class_time"])
    if total <= MAX_PLANNED_WEEK:
        return []
    return [f"Your planned week adds up to {_g(total)} hours, more than the {_g(MAX_PLANNED_WEEK)} "
            "hour limit. Lower some hours."]


def validate_baseline(hours: dict, settings: dict, extra_types: set[str]) -> list[str]:
    """Rule failures that need the class settings. Empty when the baseline may be submitted."""
    problems = _type_problems(hours, settings, extra_types)
    mins = minimums(hours, settings["study_ratio"], settings["credits"])
    if hours["study_this"] < mins["this"]:
        problems.append(f"Study for this class must be at least {_g(mins['this'])} hours a week "
                        f"({_g(settings['study_ratio'])} hours x {_g(settings['credits'])} credits).")
    if hours["study_other"] < mins["other"]:
        credits = sum(c["credits"] for c in hours["other_classes"])
        problems.append(f"Study for other classes must be at least {_g(mins['other'])} hours a week "
                        f"({_g(settings['study_ratio'])} hours x {_g(credits)} credits).")
    return problems + _total_problems(hours, settings)


def validate_weekly(hours: dict, settings: dict, extra_types: set[str]) -> list[str]:
    return _type_problems(hours, settings, extra_types) + _total_problems(hours, settings)


# Spec §6.2 ranges: (label, inclusive lower bound, exclusive upper bound or None).
STUDY_RANGES = [("0–9", 0, 10), ("10–19", 10, 20), ("20–29", 20, 30), ("30+", 30, None)]  # noqa: RUF001
SMALL_RANGES = [("0", 0, 0.5), ("1–5", 0.5, 5.5), ("6–15", 5.5, 15.5), ("16+", 15.5, None)]  # noqa: RUF001

CATEGORIES: list[tuple[str, str, list]] = [
    ("study_this", "Study for this class", STUDY_RANGES),
    ("study_other", "Study for other classes", STUDY_RANGES),
    ("other_class_time", "Class time in other classes", SMALL_RANGES),
    ("work", "Work", SMALL_RANGES),
    ("care", "Care (child and elder care combined)", SMALL_RANGES),
    ("activities", "Extracurricular activities (all combined)", SMALL_RANGES),
]


def category_values(hours: dict) -> dict[str, float]:
    return {
        "study_this": hours["study_this"], "study_other": hours["study_other"],
        "other_class_time": sum(c["class_time"] for c in hours["other_classes"]),
        "work": hours["work"], "care": hours["childcare"] + hours["eldercare"],
        "activities": sum(a["hours"] for a in hours["activities"]),
    }


def range_index(value: float, ranges: list) -> int:
    for i, (_, low, high) in enumerate(ranges):
        if value >= low and (high is None or value < high):
            return i
    return len(ranges) - 1


def distribution(per_student: list[dict | None], mine: dict | None = None) -> dict:
    """Counts per category and range. ``per_student`` holds a reported hours dict or
    None (not reported); ``mine`` is the caller's own hours, to mark their ranges."""
    my_values = category_values(mine) if mine is not None else None
    categories = []
    for key, label, ranges in CATEGORIES:
        counts = [0] * len(ranges)
        for hours in per_student:
            if hours is not None:
                counts[range_index(category_values(hours)[key], ranges)] += 1
        mine_index = range_index(my_values[key], ranges) if my_values is not None else None
        categories.append({
            "key": key, "label": label,
            "ranges": [{"label": r[0], "count": counts[i], "mine": i == mine_index} for i, r in enumerate(ranges)],
        })
    return {"categories": categories, "not_reported": sum(1 for h in per_student if h is None),
            "you_reported": my_values is not None}


def schedule_view(student) -> dict | None:
    """A student's term schedule as the API shows it: the courses and their total credits."""
    if not student.schedule:
        return None
    return {"credits": sum(c.credits for c in student.schedule),
            "courses": [{"name": c.name, "credits": c.credits, "thisClass": c.class_id is not None}
                        for c in student.schedule]}


def schedule_other_classes(student) -> list[dict] | None:
    """The courses on the student's schedule other than this class, as baseline "other classes" rows.

    The registrar knows these classes and their credits, so a scheduled student does not enter them. A class
    meets one hour a week for each credit. None when the student has no schedule.
    """
    if not student or not student.schedule:
        return None
    return [{"name": c.name, "credits": c.credits, "class_time": c.credits}
            for c in student.schedule if c.class_id is None]


def _floored_classes(classes: list[dict], student) -> list[dict]:
    """Other classes under the Carnegie rule: the registrar's schedule when there is one, and at least one
    class hour a week for each credit."""
    registrar = schedule_other_classes(student)
    rows = registrar if registrar is not None else [dict(c) for c in classes]
    return [{**c, "class_time": max(c["class_time"], c["credits"])} for c in rows]


def apply_floors(baselines: list[dict], updates: list[dict], settings: dict, student) -> tuple[list[dict], list[dict]]:
    """Copies of a student's stored rows raised to the Carnegie minimums (spec §5.3).

    Rows saved before the floors existed, or seeded without them, can hold zero class time or study. Every
    reader sees at least: one class hour a week per credit for other classes, and the class's study ratio
    times the credits, for this class and for the other classes.
    """
    credits = settings.get("credits")
    ratio = settings["study_ratio"]
    fixed_baselines = []
    for b in baselines:
        classes = _floored_classes(b.get("other_classes") or [], student)
        row = {**b, "other_classes": classes,
               "study_other_hours": max(b.get("study_other_hours") or 0, ratio * sum(c["credits"] for c in classes))}
        if credits is not None:
            row["study_this_hours"] = max(b.get("study_this_hours") or 0, ratio * credits)
        fixed_baselines.append(row)
    fixed_updates = [{**u, "other_classes": _floored_classes(u.get("other_classes") or [], student)} for u in updates]
    return fixed_baselines, fixed_updates
