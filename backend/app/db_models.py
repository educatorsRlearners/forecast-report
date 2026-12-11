"""SQLAlchemy tables backing the SQL AppStore. See app/store.py's module
docstring for the dict shapes these mirror."""

from __future__ import annotations

from sqlalchemy import JSON, Boolean, Float, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class LeagueSettingsRow(Base):
    __tablename__ = "league_settings"

    class_id: Mapped[str] = mapped_column(String, primary_key=True)
    weights: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    # [{lower, upper}, ...] lowest score range first; None means the default score ranges.
    score_ranges: Mapped[list | None] = mapped_column(JSON, nullable=True)
    # Whether students see My focus (spec 13). Class-wide, off by default.
    show_focus: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")


class BaselineRow(Base):
    __tablename__ = "baselines"

    pk: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    id: Mapped[str] = mapped_column(String, unique=True, index=True)
    class_id: Mapped[str] = mapped_column(String, index=True)
    student_id: Mapped[str] = mapped_column(String, index=True)
    work_hours: Mapped[float] = mapped_column(Float)
    childcare_hours: Mapped[float] = mapped_column(Float)
    eldercare_hours: Mapped[float] = mapped_column(Float)
    status: Mapped[str] = mapped_column(String)
    effective_from_week: Mapped[int | None] = mapped_column(Integer, nullable=True)
    submitted_at: Mapped[str] = mapped_column(String)
    decided_by: Mapped[str | None] = mapped_column(String, nullable=True)
    decided_at: Mapped[str | None] = mapped_column(String, nullable=True)
    activities: Mapped[list | None] = mapped_column(JSON, nullable=True)
    other_classes: Mapped[list | None] = mapped_column(JSON, nullable=True)
    study_this_hours: Mapped[float] = mapped_column(Float, default=0, server_default="0")
    study_other_hours: Mapped[float] = mapped_column(Float, default=0, server_default="0")
    message: Mapped[str | None] = mapped_column(Text, nullable=True)


class WeeklyUpdateRow(Base):
    __tablename__ = "weekly_updates"

    pk: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    id: Mapped[str] = mapped_column(String, unique=True, index=True)
    class_id: Mapped[str] = mapped_column(String, index=True)
    student_id: Mapped[str] = mapped_column(String, index=True)
    week_id: Mapped[str] = mapped_column(String)
    week_number: Mapped[int] = mapped_column(Integer)
    work_hours: Mapped[float] = mapped_column(Float)
    childcare_hours: Mapped[float] = mapped_column(Float)
    eldercare_hours: Mapped[float] = mapped_column(Float)
    entered_at: Mapped[str] = mapped_column(String)
    reversed_by: Mapped[str | None] = mapped_column(String, nullable=True)
    reversed_at: Mapped[str | None] = mapped_column(String, nullable=True)
    activities: Mapped[list | None] = mapped_column(JSON, nullable=True)
    other_classes: Mapped[list | None] = mapped_column(JSON, nullable=True)
    # id of the later update that replaced this one for the same week. The row is
    # kept so reversing the later update can restore these hours.
    superseded_by: Mapped[str | None] = mapped_column(String, nullable=True)


class NoteRow(Base):
    __tablename__ = "notes"

    pk: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    id: Mapped[str] = mapped_column(String, unique=True, index=True)
    instructor_id: Mapped[str] = mapped_column(String, index=True)
    class_id: Mapped[str] = mapped_column(String, index=True)
    student_id: Mapped[str] = mapped_column(String, index=True)
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(String)
    # instructor_id holds the author's id whatever the role (an advisor, #132, writes here too).
    author_role: Mapped[str] = mapped_column(String, default="instructor", server_default="instructor")
    goal_agreed: Mapped[str | None] = mapped_column(String, nullable=True)
    goal_met_at: Mapped[str | None] = mapped_column(String, nullable=True)


class ChangeLogRow(Base):
    __tablename__ = "change_log"

    pk: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    id: Mapped[str] = mapped_column(String, unique=True, index=True)
    class_id: Mapped[str] = mapped_column(String, index=True)
    actor_id: Mapped[str] = mapped_column(String)
    actor_role: Mapped[str | None] = mapped_column(String, nullable=True)
    action: Mapped[str] = mapped_column(String)
    student_id: Mapped[str] = mapped_column(String, index=True)
    week_id: Mapped[str | None] = mapped_column(String, nullable=True)
    old_values: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    new_values: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    at: Mapped[str] = mapped_column(String)


class CommitmentSettingsRow(Base):
    """Per-class commitment settings: this class's credits and class time, the study ratio, activity types."""

    __tablename__ = "commitment_settings"

    class_id: Mapped[str] = mapped_column(String, primary_key=True)
    credits: Mapped[float | None] = mapped_column(Float, nullable=True)
    class_time: Mapped[float | None] = mapped_column(Float, nullable=True)
    study_ratio: Mapped[float] = mapped_column(Float, default=2.0)
    activity_types: Mapped[list | None] = mapped_column(JSON, nullable=True)


class ResourceRow(Base):
    """One resource in a class's own copy of the catalogue (spec 10.1)."""

    __tablename__ = "resources"

    pk: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    id: Mapped[str] = mapped_column(String, unique=True, index=True)
    class_id: Mapped[str] = mapped_column(String, index=True)
    key: Mapped[str] = mapped_column(String)  # the trigger mapping names this, never the id
    category: Mapped[str] = mapped_column(String)
    name: Mapped[str] = mapped_column(String)
    description: Mapped[str] = mapped_column(Text)
    location: Mapped[str] = mapped_column(String, default="")
    link: Mapped[str] = mapped_column(String, default="")
    hours: Mapped[str] = mapped_column(String, default="")
    contact: Mapped[str] = mapped_column(String, default="")
    cost: Mapped[str] = mapped_column(String, default="")
    audience: Mapped[str] = mapped_column(String, default="")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    is_placeholder: Mapped[bool] = mapped_column(Boolean, default=False)


class ReferralRow(Base):
    __tablename__ = "referrals"

    pk: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    id: Mapped[str] = mapped_column(String, unique=True, index=True)
    class_id: Mapped[str] = mapped_column(String, index=True)
    student_id: Mapped[str] = mapped_column(String, index=True)
    instructor_id: Mapped[str] = mapped_column(String)
    resource_id: Mapped[str] = mapped_column(String)
    message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[str] = mapped_column(String)


class FocusAckRow(Base):
    """A goal-met acknowledgement a student has already seen (shown once)."""

    __tablename__ = "focus_acks"

    pk: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    class_id: Mapped[str] = mapped_column(String, index=True)
    student_id: Mapped[str] = mapped_column(String, index=True)
    factor_key: Mapped[str] = mapped_column(String)
    week: Mapped[int] = mapped_column(Integer)
