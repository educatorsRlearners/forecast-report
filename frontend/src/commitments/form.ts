// Form state and checks for the commitments screens. The server enforces every limit;
// these checks only give the student an inline message before they submit.
import type { Baseline, CommitmentHoursInput, CommitmentSettings, WeeklyHoursInput } from "../api/commitments";

export const MAX_ACTIVITIES = 10;
export const MAX_OTHER_CLASSES = 10;
export const MAX_NAME = 40;
export const MAX_PLANNED_WEEK = 120;
export const MAX_MESSAGE = 500;

export interface ActivityRow {
  type: string;
  hours: string;
}
export interface OtherClassRow {
  name: string;
  credits: string;
  classTime: string;
}
export interface FormState {
  work: string;
  childcare: string;
  eldercare: string;
  activities: ActivityRow[];
  otherClasses: OtherClassRow[];
  studyThis: string;
  studyOther: string;
}

/** Inline messages keyed by field: work, activities.0.hours, otherClasses.1.name, studyThis, total, ... */
export type FormErrors = Record<string, string>;

export const emptyForm = (): FormState => ({
  work: "0",
  childcare: "0",
  eldercare: "0",
  activities: [],
  otherClasses: [],
  studyThis: "0",
  studyOther: "0",
});

const text = (n: number | null | undefined) => String(n ?? 0);

/** Start the form from the student's latest baseline (or a weekly update's hours), if there is one. */
export function formFrom(
  source:
    | {
        work: number;
        childcare: number;
        eldercare: number;
        activities: { type: string; hours: number }[];
        otherClasses: { name: string; credits: number; classTime: number }[];
        studyThis: number;
        studyOther: number;
      }
    | null
    | undefined,
): FormState {
  if (!source) return emptyForm();
  return {
    work: text(source.work),
    childcare: text(source.childcare),
    eldercare: text(source.eldercare),
    activities: source.activities.map((a) => ({ type: a.type, hours: text(a.hours) })),
    otherClasses: source.otherClasses.map((c) => ({ name: c.name, credits: text(c.credits), classTime: text(c.classTime) })),
    studyThis: text(source.studyThis),
    studyOther: text(source.studyOther),
  };
}

/** The registrar's other classes as form rows. A class meets one hour a week for each credit. */
export function otherClassesFromSchedule(schedule: { credits: number; courses: { name: string; credits: number; thisClass: boolean }[] } | null | undefined): OtherClassRow[] | null {
  if (!schedule) return null;
  return schedule.courses
    .filter((c) => !c.thisClass)
    .map((c) => ({ name: c.name, credits: text(c.credits), classTime: text(c.credits) }));
}

export const baselineAsSource = (b: Baseline) => ({
  work: b.work_hours ?? 0,
  childcare: b.childcare_hours ?? 0,
  eldercare: b.eldercare_hours ?? 0,
  activities: b.activities ?? [],
  otherClasses: (b.other_classes ?? []).map((c) => ({ name: c.name, credits: c.credits, classTime: c.class_time })),
  studyThis: b.study_this_hours ?? 0,
  studyOther: b.study_other_hours ?? 0,
});

/** A blank field counts as 0; anything that is not a number is NaN. */
export const num = (value: string): number => (value.trim() === "" ? 0 : Number(value));

const halfStep = (n: number) => Math.abs(n * 2 - Math.round(n * 2)) < 1e-9;

export function toBaselineInput(state: FormState): CommitmentHoursInput {
  return { ...toWeeklyInput(state), study_this: num(state.studyThis), study_other: num(state.studyOther) };
}

export function toWeeklyInput(state: FormState): WeeklyHoursInput {
  return {
    work: num(state.work),
    childcare: num(state.childcare),
    eldercare: num(state.eldercare),
    activities: state.activities.map((a) => ({ type: a.type, hours: num(a.hours) })),
    other_classes: state.otherClasses.map((c) => ({ name: c.name.trim(), credits: num(c.credits), class_time: num(c.classTime) })),
  };
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const safe = (n: number) => (Number.isFinite(n) ? n : 0);

export function otherCredits(state: FormState): number {
  return sum(state.otherClasses.map((c) => safe(num(c.credits))));
}

/** What the server counts for the planned week: this class's class time plus every section. */
export function plannedTotal(state: FormState, classTime: number): number {
  return (
    classTime +
    safe(num(state.work)) +
    safe(num(state.childcare)) +
    safe(num(state.eldercare)) +
    sum(state.activities.map((a) => safe(num(a.hours)))) +
    sum(state.otherClasses.map((c) => safe(num(c.classTime)))) +
    safe(num(state.studyThis)) +
    safe(num(state.studyOther))
  );
}

export interface Minimums {
  thisClass: number;
  otherClasses: number;
  otherCredits: number;
}

export function minimums(state: FormState, settings: CommitmentSettings): Minimums {
  const credits = otherCredits(state);
  return {
    thisClass: settings.study_ratio * (settings.credits ?? 0),
    otherClasses: settings.study_ratio * credits,
    otherCredits: credits,
  };
}

/** Study hours never sit below the minimum: raise any field that is empty, not a number, or too low. */
export function withStudyFloor(state: FormState, settings: CommitmentSettings): FormState {
  const mins = minimums(state, settings);
  const lift = (value: string, floor: number) => {
    const n = num(value);
    return Number.isNaN(n) || n < floor ? String(floor) : value;
  };
  const studyThis = lift(state.studyThis, mins.thisClass);
  const studyOther = lift(state.studyOther, mins.otherClasses);
  return studyThis === state.studyThis && studyOther === state.studyOther ? state : { ...state, studyThis, studyOther };
}

const g = (n: number) => String(Number(n.toFixed(2)));

function range(errors: FormErrors, key: string, label: string, value: string, max: number, step: boolean) {
  const n = num(value);
  if (Number.isNaN(n)) errors[key] = `${label}: enter a number of hours.`;
  else if (n < 0 || n > max) errors[key] = `${label}: enter between 0 and ${max} hours.`;
  else if (step && !halfStep(n)) errors[key] = `${label}: use half-hour steps, such as 2 or 2.5.`;
}

/**
 * `withStudy` is true for a baseline. A weekly update has no study plan to check, but the study
 * hours carried over from the baseline still count towards the planned week.
 */
export function validate(state: FormState, settings: CommitmentSettings, withStudy: boolean): FormErrors {
  const errors: FormErrors = {};
  range(errors, "work", "Work", state.work, 80, true);
  range(errors, "childcare", "Child care", state.childcare, 80, true);
  range(errors, "eldercare", "Elder care", state.eldercare, 80, true);
  if (state.activities.length > MAX_ACTIVITIES) errors.activities = `Add at most ${MAX_ACTIVITIES} activities.`;
  state.activities.forEach((a, i) => {
    if (!a.type) errors[`activities.${i}.type`] = "Choose an activity type from the list.";
    range(errors, `activities.${i}.hours`, "Activity hours", a.hours, 40, true);
  });
  if (state.otherClasses.length > MAX_OTHER_CLASSES) errors.otherClasses = `Add at most ${MAX_OTHER_CLASSES} other classes.`;
  state.otherClasses.forEach((c, i) => {
    if (c.name.trim() === "") errors[`otherClasses.${i}.name`] = "Enter a course code or short title.";
    else if (c.name.length > MAX_NAME) errors[`otherClasses.${i}.name`] = `Use at most ${MAX_NAME} characters.`;
    range(errors, `otherClasses.${i}.credits`, "Credits", c.credits, 10, false);
    range(errors, `otherClasses.${i}.classTime`, "Class time", c.classTime, 20, true);
  });
  if (withStudy) {
    range(errors, "studyThis", "Study for this class", state.studyThis, 120, true);
    range(errors, "studyOther", "Study for other classes", state.studyOther, 120, true);
    const mins = minimums(state, settings);
    if (!errors.studyThis && num(state.studyThis) < mins.thisClass) {
      errors.studyThis = `Plan at least ${g(mins.thisClass)} hours of study for this class.`;
    }
    if (!errors.studyOther && num(state.studyOther) < mins.otherClasses) {
      errors.studyOther = `Plan at least ${g(mins.otherClasses)} hours of study for your other classes.`;
    }
  }
  if (Object.keys(errors).length === 0) {
    const total = plannedTotal(state, settings.class_time ?? 0);
    if (total > MAX_PLANNED_WEEK) {
      errors.total = `Your planned week adds up to ${g(total)} hours, more than the ${MAX_PLANNED_WEEK}-hour limit. Lower some hours.`;
    }
  }
  return errors;
}
