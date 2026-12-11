"""Response schemas. Field names match openapi.yaml exactly."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class Error(BaseModel):
    message: str
    status: int | None = None


class Class(BaseModel):
    id: str
    instructor_id: str
    name: str
    term_id: str
    external_id: str | None = None
    sheet_id: str | None = None


class LoginStudent(BaseModel):
    id: str
    display_name: str


class LoginClass(BaseModel):
    id: str
    name: str
    instructor_id: str
    students: list[LoginStudent]


class LoginOptions(BaseModel):
    classes: list[LoginClass]


class Me(BaseModel):
    role: Literal["student", "instructor", "advisor"]
    displayName: str
    studentId: str | None = None
    classIds: list[str]


class Week(BaseModel):
    id: str
    term_id: str
    week_number: int
    start_date: str
    end_date: str


class Criterion(BaseModel):
    id: str
    class_id: str
    key: str
    label: str
    unit: str | None = None
    default_weight: float
    sort_order: int


class Account(BaseModel):
    id: str
    role: Literal["instructor", "student"]
    student_id: str | None = None
    class_ids: list[str]
    external_id: str | None = None


class Hours(BaseModel):
    work: float = 0
    childcare: float = 0
    eldercare: float = 0


class ScoreRange(BaseModel):
    lower: int
    upper: int


class LeagueSettings(BaseModel):
    weights: dict[str, float] | None = None
    scoreRanges: list[ScoreRange]


class LeagueSettingsPatch(BaseModel):
    weights: dict[str, float] | None = None
    scoreRanges: list[ScoreRange] | None = None


class ScoreRangeLabel(BaseModel):
    label: str
    lower: int
    upper: int


class Gap(BaseModel):
    points: float
    nextScoreRange: str


class ProgressPart(BaseModel):
    key: str
    label: str
    earned: float | None = None
    possible: float | None = None
    weight: float
    effectiveWeight: float
    points: float
    missing: bool


class ProgressBreakdown(BaseModel):
    score: float | None = None
    scoreRange: ScoreRangeLabel | None = None
    parts: list[ProgressPart]


class ProgressBreakdowns(BaseModel):
    week: ProgressBreakdown
    termToDate: ProgressBreakdown


class ForecastView(BaseModel):
    state: Literal["available", "unavailable", "final"]
    label: str | None = None
    message: str | None = None
    caption: str | None = None


class StudentProgress(BaseModel):
    classId: str
    studentId: str
    week: int
    score: float | None = None
    scoreRange: ScoreRangeLabel | None = None
    gap: Gap | None = None
    movement: str | None = None
    forecast: ForecastView
    breakdown: ProgressBreakdowns


class ScoreRangeCount(ScoreRangeLabel):
    count: int


class ScoreRangeDistribution(BaseModel):
    classId: str
    week: int
    scoreRanges: list[ScoreRangeCount]
    noScore: int
    yourScoreRange: str | None = None


class SourceInfo(BaseModel):
    kind: str
    label: str
    demo: bool
    store: str


class Issue(BaseModel):
    level: Literal["error", "warning"]
    where: str
    message: str


class Bootstrap(BaseModel):
    klass: Class
    classes: list[Class]
    weeks: list[Week]
    criteria: list[Criterion]
    weights: dict[str, float]
    defaultWeights: dict[str, float]
    accounts: list[Account]
    weeksWithData: list[str]
    latestCompleteWeekId: str | None = None
    source: SourceInfo
    lastUpdated: int
    issues: list[Issue] = Field(default_factory=list)


class Activity(BaseModel):
    type: str
    hours: float


class OtherClass(BaseModel):
    name: str
    credits: float
    class_time: float


class Baseline(BaseModel):
    id: str | None = None
    student_id: str
    work_hours: float = 0
    childcare_hours: float = 0
    eldercare_hours: float = 0
    activities: list[Activity] = Field(default_factory=list)
    other_classes: list[OtherClass] = Field(default_factory=list)
    study_this_hours: float = 0
    study_other_hours: float = 0
    status: str
    effective_from_week: int | None = None
    submitted_at: str | None = None
    decided_by: str | None = None
    decided_at: str | None = None
    message: str | None = None


class WeeklyUpdate(BaseModel):
    id: str | None = None
    student_id: str
    week_id: str
    week_number: int
    work_hours: float = 0
    childcare_hours: float = 0
    eldercare_hours: float = 0
    activities: list[Activity] = Field(default_factory=list)
    other_classes: list[OtherClass] = Field(default_factory=list)
    entered_at: str | None = None
    reversed_by: str | None = None
    reversed_at: str | None = None


class ChangeLogEntry(BaseModel):
    id: str
    actor_id: str
    actor_role: Literal["student", "instructor"] | None = None
    action: Literal["baseline.submit", "baseline.approve", "baseline.reject", "weekly.set", "weekly.reverse",
                    "referral", "settings.show_focus", "note.add", "note.goal_met"]
    student_id: str
    week_id: str | None = None
    old_values: dict[str, Any] | None = None
    new_values: dict[str, Any] | None = None
    at: str


class WeekHours(BaseModel):
    work: float = 0
    childcare: float = 0
    eldercare: float = 0
    activities: list[Activity] = Field(default_factory=list)
    other_classes: list[OtherClass] = Field(default_factory=list)
    study_this: float = 0
    study_other: float = 0


class WeekCommitments(BaseModel):
    week_number: int
    hours: WeekHours
    source: str
    total: float | None = None
    band: Literal["on_track", "could_help", "needs_support"] | None = None


class ScheduleCourse(BaseModel):
    name: str
    credits: float
    thisClass: bool = False


class Schedule(BaseModel):
    credits: float
    courses: list[ScheduleCourse]


class Commitments(BaseModel):
    studentId: str
    schedule: Schedule | None = None
    baseline: Baseline | None = None
    activeBaseline: Baseline | None = None
    weeklyUpdates: list[WeeklyUpdate] = Field(default_factory=list)
    byWeek: list[WeekCommitments]
    editableWeeks: list[int] = Field(default_factory=list)


def _half_hour(v: float) -> float:
    if round(v * 2) != v * 2:
        raise ValueError("Hours must be in half-hour steps.")
    return v


class ActivityInput(BaseModel):
    """One extracurricular activity: a type from the class's list, never free text."""

    model_config = ConfigDict(extra="forbid")
    type: str = Field(min_length=1, max_length=60)
    hours: float = Field(ge=0, le=40)

    @field_validator("hours")
    @classmethod
    def _step(cls, v: float) -> float:
        return _half_hour(v)


class OtherClassInput(BaseModel):
    """One other class. The name is the only free text: a course code or short title."""

    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=40)
    credits: float = Field(ge=0, le=10)
    class_time: float = Field(ge=0, le=20)

    @field_validator("name")
    @classmethod
    def _trim(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Enter a course code or short title.")
        return v

    @field_validator("class_time")
    @classmethod
    def _step(cls, v: float) -> float:
        return _half_hour(v)


class WeeklyHoursInput(BaseModel):
    """Hours a weekly update replaces. The study plan is baseline-only, so it is refused here."""

    model_config = ConfigDict(extra="forbid")
    work: float = Field(0, ge=0, le=80)
    childcare: float = Field(0, ge=0, le=80)
    eldercare: float = Field(0, ge=0, le=80)
    activities: list[ActivityInput] = Field(default_factory=list, max_length=10)
    other_classes: list[OtherClassInput] = Field(default_factory=list, max_length=10)

    @field_validator("work", "childcare", "eldercare")
    @classmethod
    def _half_hour_steps(cls, v: float) -> float:
        return _half_hour(v)


class CommitmentHoursInput(WeeklyHoursInput):
    """A semester baseline: the weekly hours plus the study plan (minimums are checked against class settings)."""

    study_this: float = Field(0, ge=0, le=120)
    study_other: float = Field(0, ge=0, le=120)

    @field_validator("study_this", "study_other")
    @classmethod
    def _study_step(cls, v: float) -> float:
        return _half_hour(v)


class ActivityType(BaseModel):
    id: str
    label: str
    hidden: bool = False


class CommitmentSettings(BaseModel):
    credits: float | None = None
    class_time: float | None = None
    study_ratio: float = 2
    activity_types: list[ActivityType]
    ready: bool = False


class ActivityTypeInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str | None = Field(default=None, max_length=40)
    label: str = Field(min_length=1, max_length=40)
    hidden: bool = False


class CommitmentSettingsPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    credits: float | None = Field(default=None, gt=0, le=10)
    class_time: float | None = Field(default=None, ge=0, le=20)
    study_ratio: float | None = Field(default=None, ge=1, le=4)
    activity_types: list[ActivityTypeInput] | None = Field(default=None, max_length=30)

    @field_validator("study_ratio", "class_time")
    @classmethod
    def _step(cls, v: float | None) -> float | None:
        return v if v is None else _half_hour(v)


class BaselineDecisionRequest(BaseModel):
    decision: Literal["approved", "rejected"]
    effectiveFromWeek: int | None = None
    message: str | None = Field(default=None, max_length=500)


class PendingBaseline(BaseModel):
    baseline: Baseline
    student_id: str
    display_name: str
    weekly_total: float
    workload_band: Literal["on_track", "could_help", "needs_support"]
    flagged: bool


class TimeRange(BaseModel):
    label: str
    count: int
    mine: bool


class TimeCategory(BaseModel):
    key: str
    label: str
    ranges: list[TimeRange]


class TimeDistribution(BaseModel):
    week: int
    categories: list[TimeCategory]
    not_reported: int
    you_reported: bool


class StudentWeeklyUpdate(BaseModel):
    update: WeeklyUpdate
    student_id: str
    display_name: str


class Note(BaseModel):
    id: str
    authorId: str
    authorName: str
    authorRole: Literal["instructor", "advisor"]
    body: str
    goalAgreed: str | None = None
    goalMetAt: str | None = None
    createdAt: str


class NoteRequest(BaseModel):
    body: str = Field(min_length=1, max_length=1000)
    goalAgreed: str | None = Field(default=None, max_length=140)

    @field_validator("body", "goalAgreed", mode="before")
    @classmethod
    def _trim(cls, value):
        return value.strip() if isinstance(value, str) else value


class NotePatch(BaseModel):
    goalMet: Literal[True]


class LevelView(BaseModel):
    key: Literal["on_track", "check_in", "support_recommended", "priority_support"]
    label: str
    code: str


class FocusAreaView(BaseModel):
    key: str
    label: str
    goal: str


class WorkloadView(BaseModel):
    hours: float | None = None
    band: Literal["on_track", "could_help", "needs_support", "not_reported"]


class ClassViewRow(BaseModel):
    studentId: str
    displayName: str
    score: float | None = None
    scoreRange: ScoreRangeLabel | None = None
    movement: str | None = None
    forecast: ForecastView
    level: LevelView | None = None
    focusArea: FocusAreaView | None = None
    workload: WorkloadView
    approval: Literal["approved", "pending", "rejected", "none"]


class ClassView(BaseModel):
    classId: str
    week: int
    students: list[ClassViewRow]


class DigestRow(BaseModel):
    studentId: str
    displayName: str
    classId: str
    className: str
    level: LevelView | None = None
    focusArea: FocusAreaView | None = None
    status: Literal["new", "still", "back_on_track"]
    statusLabel: str
    progressNote: str | None = None
    notes: int = 0
    referrals: int = 0


class DigestGroup(BaseModel):
    classId: str
    className: str
    week: int
    comparedWith: int | None = None
    header: str
    message: str | None = None
    rows: list[DigestRow]


class StaffDigest(BaseModel):
    groups: list[DigestGroup]


class RefreshResult(BaseModel):
    lastUpdated: int
    issues: list[Issue] = Field(default_factory=list)
    stale: bool


class StatusResult(BaseModel):
    lastUpdated: int | None = None
    stale: bool = False
    issues: list[Issue] = Field(default_factory=list)
    source: SourceInfo


class ResourceView(BaseModel):
    id: str
    name: str
    description: str
    category: str
    location: str
    link: str
    hours: str
    contact: str
    cost: str
    audience: str


class ReferredResource(ResourceView):
    message: str | None
    referredAt: str


class SuggestionGroup(BaseModel):
    heading: str
    resources: list[ResourceView]


class MyResources(BaseModel):
    directory: list[ResourceView]
    suggestedForYou: list[SuggestionGroup]
    suggestedByInstructor: list[ReferredResource]


class ReferralRequest(BaseModel):
    resource_ids: list[str]
    message: str | None = None


class Referral(BaseModel):
    id: str
    class_id: str
    student_id: str
    resource: ResourceView
    message: str | None
    created_at: str


class ClassSettings(BaseModel):
    show_focus: bool


class ClassSettingsPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    show_focus: bool


class MyFocusItem(BaseModel):
    label: str
    goal: str


class GoalMet(BaseModel):
    factor: str
    text: str


class MyFocus(BaseModel):
    enabled: bool
    strengths: list[str] | None = None
    focus: MyFocusItem | None = None
    goalMetAcknowledgement: GoalMet | None = None


class FactorRecent(BaseModel):
    week: int
    value: float | None = None


class FactorRow(BaseModel):
    key: str
    label: str
    opposite: str
    band: Literal["on_track", "could_help", "needs_support", "not_reported"]
    bandLabel: str
    code: str
    value: float | None = None
    unit: str
    baseline: str
    recent: list[FactorRecent]


class LegendRow(BaseModel):
    key: str
    label: str
    text: str


class HoursRow(BaseModel):
    key: str
    label: str
    hours: float


class ReportActivity(BaseModel):
    type: str
    label: str
    hours: float


class StudyPlan(BaseModel):
    thisHours: float
    thisMinimum: float | None = None
    otherHours: float
    otherMinimum: float | None = None


class ReportMessage(BaseModel):
    body: str
    at: str | None = None


class ReportContext(BaseModel):
    reported: bool
    schedule: Schedule | None = None
    totalHours: float | None = None
    categories: list[HoursRow]
    activities: list[ReportActivity]
    otherClasses: list[OtherClass]
    studyPlan: StudyPlan | None = None
    messages: list[ReportMessage]


class HistoryRow(BaseModel):
    week: int
    level: LevelView | None = None
    focusArea: str | None = None


class SupportReport(BaseModel):
    classId: str
    studentId: str
    displayName: str
    week: int
    level: LevelView | None = None
    focusArea: FocusAreaView | None = None
    focusText: str
    moveUp: str | None = None
    forecast: ForecastView
    factors: list[FactorRow]
    legend: list[LegendRow]
    context: ReportContext
    history: list[HistoryRow]
    notes: list[Note]
    referrals: list[Referral]
