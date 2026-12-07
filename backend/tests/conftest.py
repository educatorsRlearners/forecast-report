import pytest
from fastapi.testclient import TestClient

from app.main import create_app


class FakeClock:
    def __init__(self, start: float = 1_800_000_000.0):
        self.now = start

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


@pytest.fixture
def clock():
    return FakeClock()


@pytest.fixture
def app(clock):
    return create_app(clock=clock, frontend_dir=None)


def _client(app, token=None):
    client = TestClient(app)
    if token:
        client.headers.update({"Authorization": f"Bearer {token}"})
    return client


@pytest.fixture
def anon(app):
    return _client(app)


@pytest.fixture
def instructor(app):
    return _client(app, "i1")


@pytest.fixture
def ada(app):
    return _client(app, "s01")


@pytest.fixture
def ben(app):
    return _client(app, "s02")


def study_other(sid: str, class_id: str = "c1") -> float:
    """The weekly study for other classes the registrar's schedule requires of a student (2 hours a credit)."""
    from app.toy_seed import build_students

    student = next(s for s in build_students(class_id) if s.id == sid)
    return 2 * sum(c.credits for c in student.schedule if c.class_id is None)


def registrar_other_classes(sid: str, class_id: str = "c1") -> list[dict]:
    """The other classes the registrar lists for a student, as a baseline stores them."""
    from app.toy_seed import build_students

    student = next(s for s in build_students(class_id) if s.id == sid)
    return [{"name": c.name, "credits": c.credits, "class_time": c.credits} for c in student.schedule if c.class_id is None]


def other_credits(sid: str, class_id: str = "c1") -> float:
    return sum(c["credits"] for c in registrar_other_classes(sid, class_id))


def overhead(sid: str, class_id: str = "c1") -> float:
    """Weekly hours the registrar's other classes add at the default ratio: class time plus study (3 hours a credit)."""
    return 3 * other_credits(sid, class_id)
