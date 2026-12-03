"""The starter resource catalogue and the fixed trigger mapping (spec 10.1 and 10.2). No I/O.

Every class gets its own copy of the catalogue. A trigger names resource keys, never ids, so the same
mapping works for every class. The mapping is fixed in code for the MVP (no editing endpoint).

Text here reaches students, so it names no factor, level or band (spec 10.3).
"""

from __future__ import annotations

MAX_MESSAGE = 500

# Category order is the directory order.
CATEGORIES = ["Academic support", "Advising and coaching", "Health and wellbeing", "Family and care",
              "Money and basic needs", "Campus services", "Sport and activities"]

# key, category, name, description, location, link, hours, contact, cost, audience
_CATALOGUE: list[tuple[str, str, str, str, str, str, str, str, str, str]] = [
    ("study_groups", "Academic support", "Peer study groups",
     "Small groups of students from your course who meet weekly to work through problem sets together.",
     "Library, level 2 group rooms", "", "Mon to Thu, 5 pm to 7 pm", "studygroups@campus.example", "Free",
     "All students"),
    ("tutoring", "Academic support", "Free tutoring centre",
     "Drop-in and booked sessions with trained peer tutors in physics, data, maths and writing.",
     "Learning Commons, room 120", "", "Mon to Fri, 10 am to 6 pm", "tutoring@campus.example", "Free",
     "All students"),
    ("maths_centre", "Academic support", "Maths help centre",
     "Walk-in help with calculus, statistics and algebra from graduate tutors.",
     "Science Building, room 214", "", "Mon to Fri, 11 am to 4 pm", "mathcentre@campus.example", "Free",
     "All students"),
    ("writing_centre", "Academic support", "Writing centre",
     "One-to-one feedback on lab reports, essays and project write-ups at any stage.",
     "Learning Commons, room 140", "", "Mon to Fri, 9 am to 5 pm", "writing@campus.example", "Free",
     "All students"),
    ("public_speaking", "Academic support", "Public speaking coaching",
     "Practice sessions and short workshops on speaking up in seminars and giving presentations.",
     "Student Union, room 3", "", "Wednesdays, 3 pm to 5 pm", "speaking@campus.example", "Free",
     "All students"),
    ("office_hours", "Academic support", "Guide to office hours",
     "A short guide to what to bring to office hours and how to make the most of ten minutes with your instructor.",
     "", "https://campus.example/office-hours", "", "officehours@campus.example", "Free", "All students"),
    ("academic_coaching", "Advising and coaching", "Academic coaching",
     "Six one-to-one sessions on study routines, note-taking and planning your term.",
     "Student Success Office, room 210", "", "Mon to Fri, 9 am to 4 pm", "coaching@campus.example", "Free",
     "All students"),
    ("time_management_coaching", "Advising and coaching", "Time-management coaching",
     "Practical help building a weekly plan around classes, work and family.",
     "Student Success Office, room 212", "", "Tue and Thu, 10 am to 3 pm", "timeplan@campus.example", "Free",
     "All students"),
    ("academic_advising", "Advising and coaching", "Academic advising",
     "Talk through your course load, your degree plan and options for changing your schedule.",
     "Advising Centre, first floor", "", "Mon to Fri, 8:30 am to 4:30 pm", "advising@campus.example", "Free",
     "All students"),
    ("dean_of_students", "Advising and coaching", "Dean of students office",
     "A first point of contact when life gets in the way of class: letters, extensions and referrals.",
     "Administration Building, room 101", "", "Mon to Fri, 9 am to 4 pm", "dean@campus.example", "Free",
     "All students"),
    ("counselling", "Health and wellbeing", "Counselling service",
     "Confidential counselling and wellbeing workshops with licensed counsellors.",
     "Health Centre, second floor", "", "Mon to Fri, 8 am to 5 pm", "counselling@campus.example", "Free",
     "All students"),
    ("health_services", "Health and wellbeing", "Student health services",
     "Same-week appointments with a nurse or doctor, plus vaccinations and sick notes.",
     "Health Centre, ground floor", "", "Mon to Fri, 8 am to 5 pm", "health@campus.example",
     "Free with student card", "All students"),
    ("caregiver_support", "Health and wellbeing", "Caregiver support group",
     "A monthly peer group for students who look after a parent, partner or other relative.",
     "Student Union, room 5", "", "First Tuesday of the month, 6 pm", "caregivers@campus.example", "Free",
     "Students who care for a relative"),
    ("disability_services", "Health and wellbeing", "Disability services",
     "Learning accommodations, accessible formats and assistive technology.",
     "Access Office, room 105", "", "Mon to Fri, 9 am to 4 pm", "access@campus.example", "Free",
     "Students with a documented need"),
    ("campus_childcare", "Family and care", "Campus childcare centre",
     "Licensed childcare for children aged 6 months to 5 years, with priority places for students.",
     "Family Centre, East Campus", "", "Mon to Fri, 7:30 am to 5:30 pm", "childcare@campus.example",
     "Reduced fees for students", "Students with young children"),
    ("childcare_subsidies", "Family and care", "Childcare subsidy fund",
     "Grants that cover part of your childcare costs while you are in class.",
     "Financial Aid Office, room 118", "", "Mon to Fri, 9 am to 4 pm", "childcaregrants@campus.example", "Free",
     "Students with children"),
    ("student_parent_group", "Family and care", "Student parent group",
     "Meet other student parents, share tips and swap babysitting.",
     "Family Centre, East Campus", "", "Thursdays, 12 pm to 1 pm", "parents@campus.example", "Free",
     "Students with children"),
    ("financial_aid", "Money and basic needs", "Financial aid office",
     "Bursaries, loans and one-to-one help with a budget or an unexpected bill.",
     "Financial Aid Office, room 118", "", "Mon to Fri, 9 am to 4 pm", "finaid@campus.example", "Free",
     "All students"),
    ("emergency_funds", "Money and basic needs", "Emergency fund",
     "Small, fast grants for rent, travel, repairs or a missed pay cheque.",
     "Financial Aid Office, room 118", "", "Mon to Fri, 9 am to 4 pm", "emergencyfund@campus.example", "Free",
     "All students"),
    ("on_campus_jobs", "Money and basic needs", "On-campus jobs board",
     "Part-time jobs on campus that work around your timetable.",
     "", "https://campus.example/jobs", "", "jobs@campus.example", "Free", "All students"),
    ("food_pantry", "Money and basic needs", "Campus food pantry",
     "Free groceries and a weekly hot meal, no questions asked.",
     "Student Union basement", "", "Mon, Wed and Fri, 11 am to 2 pm", "pantry@campus.example", "Free",
     "All students"),
    ("housing_help", "Money and basic needs", "Housing help desk",
     "Advice on finding and keeping housing, and emergency short-term rooms.",
     "Student Union, room 8", "", "Mon to Fri, 10 am to 3 pm", "housing@campus.example", "Free", "All students"),
    ("first_gen", "Campus services", "First-generation student programme",
     "Mentoring, a welcome community and workshops for students who are first in their family at university.",
     "Student Success Office, room 220", "", "Mon to Fri, 9 am to 4 pm", "firstgen@campus.example", "Free",
     "First-generation students"),
    ("library", "Campus services", "Library and research help",
     "Study spaces, laptop loans and research librarians who can help you find sources.",
     "Main Library", "", "Daily, 8 am to 11 pm", "library@campus.example", "Free", "All students"),
    ("it_help", "Campus services", "IT help desk",
     "Help with your account, wifi, software licences and borrowing equipment.",
     "Library, ground floor", "", "Mon to Fri, 8 am to 6 pm", "ithelp@campus.example", "Free", "All students"),
    ("athletics_support", "Sport and activities", "Athletics academic support",
     "Study hall, travel-week planning and tutoring set up for students on a university team.",
     "Athletics Centre, room 30", "", "Mon to Thu, 4 pm to 8 pm", "athleticsacademic@campus.example", "Free",
     "University team members"),
]

CATALOGUE_KEYS = [row[0] for row in _CATALOGUE]


def catalogue_for(class_id: str) -> list[dict]:
    """This class's own copy of the starter catalogue. Every item is enabled and has contact details."""
    return [{"id": f"{class_id}-r-{key}", "class_id": class_id, "key": key, "category": category, "name": name, "description": desc,
             "location": location, "link": link, "hours": hours, "contact": contact, "cost": cost,
             "audience": audience, "enabled": True, "is_placeholder": False}
            for key, category, name, desc, location, link, hours, contact, cost, audience in _CATALOGUE]


# Factor triggers fire when the factor is in could help or needs support (spec 10.2). Records complete has
# no triggers. Commitment triggers fire on hours above 0 (or a university team activity).
FACTOR_TRIGGERS = ("steady_progress", "work_submitted", "attendance", "participation", "on_track_to_pass",
                   "manageable_workload")
COMMITMENT_TRIGGERS = ("child_care", "elder_care", "work_hours", "university_team")

# Trigger -> (neutral heading, resource keys). Insertion order decides where a resource appears first.
TRIGGERS: dict[str, tuple[str, list[str]]] = {
    "child_care": ("Resources for students with caring responsibilities",
                   ["campus_childcare", "childcare_subsidies", "student_parent_group"]),
    "elder_care": ("Resources for students with caring responsibilities", ["caregiver_support", "counselling"]),
    "work_hours": ("Resources for students who work", ["financial_aid", "emergency_funds", "on_campus_jobs"]),
    "university_team": ("Resources for students on a university team", ["athletics_support"]),
    "work_submitted": ("Resources for building study habits",
                       ["study_groups", "tutoring", "academic_coaching", "time_management_coaching"]),
    "on_track_to_pass": ("Resources for extra course help",
                         ["tutoring", "maths_centre", "writing_centre", "study_groups", "office_hours"]),
    "steady_progress": ("Resources for steady study routines", ["tutoring", "academic_coaching", "counselling"]),
    "manageable_workload": ("Resources for planning a full week",
                            ["academic_advising", "financial_aid", "time_management_coaching"]),
    "attendance": ("Resources for planning your time on campus",
                   ["academic_advising", "dean_of_students", "health_services"]),
    "participation": ("Resources for joining in discussions", ["public_speaking", "office_hours"]),
}

# Spec 10.2: always in the directory. The directory lists every visible resource; a test checks these exist.
ALWAYS_IN_DIRECTORY = ["counselling", "food_pantry", "housing_help", "disability_services", "first_gen", "library",
                       "it_help", "office_hours"]


def is_visible(resource: dict) -> bool:
    """The placeholder rule: a student never sees a placeholder, a switched-off resource, or one with
    neither a contact nor a link."""
    return bool(resource["enabled"] and not resource["is_placeholder"]
                and ((resource["contact"] or "").strip() or (resource["link"] or "").strip()))


def student_view(resource: dict) -> dict:
    return {k: resource[k] for k in ("id", "name", "description", "category", "location", "link", "hours",
                                     "contact", "cost", "audience")}


def fired_triggers(bands: dict[str, str], commitments: dict[str, bool]) -> list[str]:
    """The triggers that fire, in TRIGGERS order. `bands` maps factor key to band; `commitments` maps a
    commitment trigger to whether it applies."""
    return [t for t in TRIGGERS
            if (t in FACTOR_TRIGGERS and bands.get(t) in ("could_help", "needs_support"))
            or (t in COMMITMENT_TRIGGERS and commitments.get(t))]


def suggestions(fired: list[str], visible: list[dict], exclude_ids: set[str]) -> list[dict]:
    """Groups of `{heading, resources}`. A resource sits under the first heading that names it. A heading
    shared by two triggers is one group. Resources in `exclude_ids` are left out."""
    by_key: dict[str, list[dict]] = {}
    for r in visible:
        by_key.setdefault(r["key"], []).append(r)
    seen: set[str] = set(exclude_ids)
    groups: dict[str, list[dict]] = {}
    for trigger in fired:
        heading, keys = TRIGGERS[trigger]
        for key in keys:
            for r in by_key.get(key, []):
                if r["id"] not in seen:
                    seen.add(r["id"])
                    groups.setdefault(heading, []).append(student_view(r))
    return [{"heading": h, "resources": rs} for h, rs in groups.items()]


def referral_view(ref: dict, by_id: dict[str, dict]) -> dict:
    """A referral as the instructor sees it, with its resource."""
    return {"id": ref["id"], "class_id": ref["class_id"], "student_id": ref["student_id"],
            "resource": student_view(by_id[ref["resource_id"]]), "message": ref["message"],
            "created_at": ref["created_at"]}
