"""Reading level of the student Guide (#228, spec §12).

Reads the same content file the Guide screen renders from, fills in sample numbers, and
checks each page's Flesch-Kincaid grade, the whole Guide's average and every sentence's length.
"""

import json
import re
from pathlib import Path

import pytest
import textstat

CONTENT = Path(__file__).resolve().parents[2] / "frontend" / "src" / "guide" / "content.json"
PAGE_LIMIT = 9.0
AVERAGE_LIMIT = 8.5
SENTENCE_LIMIT = 25

SAMPLES = {
    "credits": "3", "ratio": "2", "hours": "6", "totalCredits": "16", "totalHours": "32",
    "week": "12", "weekHours": "54.5", "scoreRange": "80-89", "gapPoints": "5.2", "nextScoreRange": "90-100",
    "forecast": "70-89 likely", "finalScoreRange": "80-89", "forecastMessage": "Forecast available after 3 more weeks of scores",
}

# The states a student can see, as the values the Guide knows in each (Guide.tsx, ownValues). The
# commitments flags hold no text; they only pick the Planning a week card.
DURING_TERM = {"credits", "ratio", "hours", "totalCredits", "totalHours", "week", "weekHours", "scoreRange", "gapPoints",
               "nextScoreRange", "forecast"}
STATES = {
    "numbers": DURING_TERM,
    "examples": set(),
    "term over": DURING_TERM - {"scoreRange", "gapPoints", "nextScoreRange", "forecast"} | {"finalScoreRange"},
    "no commitments": {"noCommitments", "scoreRange", "forecastMessage"},
    "pending": {"commitmentsPending"},
    "rejected": {"commitmentsRejected"},
}

GUIDE = json.loads(CONTENT.read_text())


def fill(text: str) -> str:
    return re.sub(r"\{(\w+)\}", lambda m: SAMPLES[m.group(1)], text)


def own_line(block: dict, known: set[str]) -> str | None:
    """What an own-numbers card shows, chosen as the screen chooses it; None when there is no card."""
    if block.get("hiddenWhen") in known:
        return None
    for variant in block["variants"]:
        if set(variant["needs"]) <= known:
            return fill(variant["text"])
    return block.get("example")


def sentence(text: str) -> str:
    """List items and glossary terms read as sentences of their own."""
    text = text.strip()
    return text if text.endswith((".", "?", "!")) else f"{text}."


def page_lines(page: dict, state: str) -> list[str]:
    """The page as a student reads it in one of STATES."""
    lines = [page["heading"]]
    for block in page["blocks"]:
        kind = block["type"]
        if kind in ("p", "h3", "link"):
            lines.append(block["text"])
        elif kind == "list":
            lines.extend(block["items"])
        elif kind == "glossary":
            for item in block["items"]:
                lines.extend([item["term"], item["definition"]])
        elif kind == "own":
            line = own_line(block, STATES[state])
            if line is not None:
                lines.append(line)
        else:
            raise AssertionError(f"unknown block type {kind!r} on {page['id']}")
    return [sentence(line) for line in lines]


def every_string() -> list[str]:
    """Every piece of text the Guide can show, each variant filled with sample numbers."""
    out = [GUIDE["title"], GUIDE["intro"], GUIDE["error"]]
    for page in GUIDE["pages"]:
        out.append(page["heading"])
        for block in page["blocks"]:
            out.extend(block.get("items", []) if block["type"] == "list" else [])
            if block["type"] == "glossary":
                out.extend(f"{i['term']}. {i['definition']}" for i in block["items"])
            if block["type"] == "own":
                out.extend(fill(v["text"]) for v in block["variants"])
                out.extend([block["example"]] if "example" in block else [])
            if "text" in block:
                out.append(block["text"])
    return out


def grade(page: dict, state: str) -> float:
    return textstat.flesch_kincaid_grade(" ".join(page_lines(page, state)))


def test_the_guide_has_six_pages_in_order() -> None:
    assert [p["heading"] for p in GUIDE["pages"]] == [
        "Credit hours", "Planning a week", "Office hours", "Reading your progress", "Using resources", "Glossary",
    ]


@pytest.mark.parametrize("state", list(STATES))
def test_each_page_and_the_whole_guide_read_at_grade_8_or_so(state: str) -> None:
    grades = {p["heading"]: grade(p, state) for p in GUIDE["pages"]}
    over = {h: g for h, g in grades.items() if g > PAGE_LIMIT}
    assert not over, f"pages above grade {PAGE_LIMIT}: {over}"
    average = sum(grades.values()) / len(grades)
    assert average <= AVERAGE_LIMIT, f"the Guide averages grade {average:.1f}: {grades}"


def test_no_sentence_is_over_25_words() -> None:
    long = []
    for text in every_string():
        for part in re.split(r"(?<=[.?!])\s+", text):
            if len(part.split()) > SENTENCE_LIMIT:
                long.append(part)
    assert not long, f"sentences over {SENTENCE_LIMIT} words: {long}"


def test_every_card_text_is_read_in_some_state() -> None:
    """Each variant and example is what some state shows, so the grade checks cover every sentence."""
    shown = {line for state in STATES for p in GUIDE["pages"] for line in page_lines(p, state)}
    for page in GUIDE["pages"]:
        for block in page["blocks"]:
            if block["type"] == "own":
                texts = [fill(v["text"]) for v in block["variants"]] + [block[k] for k in ("example",) if k in block]
                missing = [t for t in texts if sentence(t) not in shown]
                assert not missing, f"no state shows {missing}"


def test_the_checks_catch_hard_text() -> None:
    """The limits are live: dense text fails them."""
    hard = {"heading": "Credit hours", "blocks": [{"type": "p", "text": (
        "Institutional accreditation determines the equivalency of instructional activities, necessitating "
        "considerable additional independent preparation commensurate with registered academic credits."
    )}]}
    assert grade(hard, "numbers") > PAGE_LIMIT


if __name__ == "__main__":  # Print the grades: uv run python tests/test_guide_reading_level.py
    for state in STATES:
        for p in GUIDE["pages"]:
            print(f"{state:14} {p['heading']:24} {grade(p, state):5.2f}")
