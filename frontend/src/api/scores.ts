// Typed readers for the Phase 2 endpoints. The server derives every number; the app only displays it.
import { request } from "./client";
import type { components } from "./schema";

export type StudentProgress = components["schemas"]["StudentProgress"];
export type ProgressBreakdown = components["schemas"]["ProgressBreakdown"];
export type ProgressPart = components["schemas"]["ProgressPart"];
export type ScoreRangeDistribution = components["schemas"]["ScoreRangeDistribution"];
export type Bootstrap = components["schemas"]["Bootstrap"];
export type ClassSummary = components["schemas"]["Class"];

export const WEEKS = Array.from({ length: 16 }, (_, i) => i + 1);

const enc = encodeURIComponent;

export const getBootstrap = (classId: string, signal?: AbortSignal) =>
  request<Bootstrap>(`/classes/${enc(classId)}/bootstrap`, { signal });

export const getProgress = (classId: string, studentId: string, week: number, signal?: AbortSignal) =>
  request<StudentProgress>(`/classes/${enc(classId)}/students/${enc(studentId)}/progress?week=${week}`, { signal });

export const getScoreRangeDistribution = (classId: string, week: number, signal?: AbortSignal) =>
  request<ScoreRangeDistribution>(`/classes/${enc(classId)}/distribution/score-ranges?week=${week}`, { signal });

export const getClasses = (signal?: AbortSignal) => request<ClassSummary[]>("/classes", { signal });

/** The week to open on: the latest complete week from bootstrap, or week 1. */
export function defaultWeek(bootstrap: Bootstrap | undefined): number {
  const id = bootstrap?.latestCompleteWeekId;
  const week = bootstrap?.weeks.find((w) => w.id === id);
  return week ? week.week_number : 1;
}

export function studentsIn(count: number): string {
  return `${count} ${count === 1 ? "student" : "students"}`;
}
