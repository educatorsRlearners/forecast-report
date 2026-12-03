// Readable wording for the change log and the weekly changes table.
import { hoursText, typeLabel } from "./types";
import type { ActivityType } from "./types";

const FIELD_LABEL: Record<string, string> = {
  work: "Work",
  childcare: "Child care",
  eldercare: "Elder care",
  study_this: "Study, this class",
  study_other: "Study, other classes",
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
  (activities ?? []).length === 0 ? "None" : (activities ?? []).map((a) => `${typeLabel(types, a.type)}: ${hoursText(a.hours)} h`).join(", ");

export const otherClassesText = (classes: { name: string; credits: number; class_time: number }[] | null | undefined) =>
  (classes ?? []).length === 0
    ? "None"
    : (classes ?? []).map((c) => `${c.name}: ${hoursText(c.credits)} credits, ${hoursText(c.class_time)} h of class`).join(", ");

/** One readable line per recorded value, for a change-log cell. */
export function valueLines(values: Record<string, unknown> | null | undefined, types: ActivityType[]): string[] {
  if (!values) return [];
  return Object.entries(values).map(([key, value]) => {
    const label = FIELD_LABEL[key] ?? key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
    if (key === "activities") return `${label}: ${activitiesText(value as { type: string; hours: number }[], types)}`;
    if (key === "other_classes") return `${label}: ${otherClassesText(value as { name: string; credits: number; class_time: number }[])}`;
    if (key === "effective_from_week") return `${label} ${String(value)}`;
    if (key === "message") return `${label}: “${String(value)}”`;
    return `${label}: ${typeof value === "number" ? `${hoursText(value)} h` : String(value)}`;
  });
}
