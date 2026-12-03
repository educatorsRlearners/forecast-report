// Readable wording for the change log and the weekly changes table.
// Note rows ("Note added", "Goal marked met") carry no values: the log never stores note or goal text.
import { hoursText, typeLabel } from "./types";
import type { ActivityType } from "./types";

const FIELD_LABEL: Record<string, string> = {
  // The keys the change log API sends (backend/app/store.py, _LOG_HOURS_KEYS).
  work_hours: "Work",
  childcare_hours: "Child care",
  eldercare_hours: "Elder care",
  study_this_hours: "Study, this class",
  study_other_hours: "Study, other classes",
  activities: "Activities",
  other_classes: "Other classes",
  effective_from_week: "Counts from week",
  message: "Message",
};

/** "w16" becomes "Week 16". No week means the entry covers the whole term. */
export const weekText = (weekId: string | null | undefined) => {
  if (!weekId) return "All weeks";
  const match = /^w(\d+)$/.exec(weekId);
  return match ? `Week ${match[1]}` : weekId;
};

export const activitiesText = (activities: { type: string; hours: number }[] | null | undefined, types: ActivityType[]) =>
  (activities ?? []).length === 0 ? "None" : (activities ?? []).map((a) => `${typeLabel(types, a.type)}: ${hoursWithUnit(a.hours)}`).join(", ");

export const otherClassesText = (classes: { name: string; credits: number; class_time: number }[] | null | undefined) =>
  (classes ?? []).length === 0
    ? "None"
    : (classes ?? []).map((c) => `${c.name}: ${hoursText(c.credits)} credits, ${hoursWithUnit(c.class_time)} of class`).join(", ");

/** A readable label for any key: the known ones above, otherwise "some_new_hours" becomes "Some new". */
export const fieldLabel = (key: string) => {
  const known = FIELD_LABEL[key];
  if (known) return known;
  const words = key.replace(/_hours$/, "").replace(/[_\s]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Other";
};

/** Hours with a non-breaking space, so "h" never wraps onto its own line. */
const hoursWithUnit = (value: number) => `${hoursText(value)}\u00a0h`;

/** One readable line per recorded value, for a change-log cell. */
export function valueLines(values: Record<string, unknown> | null | undefined, types: ActivityType[]): string[] {
  if (!values) return [];
  return Object.entries(values).map(([key, value]) => {
    const label = fieldLabel(key);
    if (key === "activities") return `${label}: ${activitiesText(value as { type: string; hours: number }[], types)}`;
    if (key === "other_classes") return `${label}: ${otherClassesText(value as { name: string; credits: number; class_time: number }[])}`;
    if (key === "effective_from_week") return `${label} ${String(value)}`;
    if (key === "message") return `${label}: “${String(value)}”`;
    return `${label}: ${typeof value === "number" ? hoursWithUnit(value) : String(value)}`;
  });
}
