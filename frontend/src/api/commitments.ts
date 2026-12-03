// Typed calls for the commitments endpoints. They all go through request() in client.ts.
import { request } from "./client";
import type { components } from "./schema";

type Schemas = components["schemas"];
export type Commitments = Schemas["Commitments"];
export type CommitmentSettings = Schemas["CommitmentSettings"];
export type CommitmentSettingsPatch = Schemas["CommitmentSettingsPatch"];
export type CommitmentHoursInput = Schemas["CommitmentHoursInput"];
export type WeeklyHoursInput = Schemas["WeeklyHoursInput"];
export type PendingBaseline = Schemas["PendingBaseline"];
export type Baseline = Schemas["Baseline"];
export type ChangeLogEntry = Schemas["ChangeLogEntry"];
export type StudentWeeklyUpdate = Schemas["StudentWeeklyUpdate"];
export type TimeDistribution = Schemas["TimeDistribution"];
export type WorkloadBand = Schemas["WorkloadBand"];
export type ClassSummary = Schemas["Class"];
export type LoginOptions = Schemas["LoginOptions"];

const own = (classId: string, studentId: string) =>
  `classId=${encodeURIComponent(classId)}&studentId=${encodeURIComponent(studentId)}`;

export const getSettings = (classId: string) =>
  request<CommitmentSettings>(`/classes/${encodeURIComponent(classId)}/commitments/settings`);

export const patchSettings = (classId: string, body: CommitmentSettingsPatch) =>
  request<CommitmentSettings>(`/classes/${encodeURIComponent(classId)}/commitments/settings`, { method: "PATCH", body });

export const getCommitments = (classId: string, studentId: string) =>
  request<Commitments>(`/me/commitments?${own(classId, studentId)}`);

export const saveBaseline = (classId: string, studentId: string, body: CommitmentHoursInput) =>
  request<Commitments>(`/me/commitments/baseline?${own(classId, studentId)}`, { method: "PUT", body });

export const saveWeeklyUpdate = (classId: string, studentId: string, week: number, body: WeeklyHoursInput) =>
  request<Commitments>(`/me/commitments/weeks/${week}?${own(classId, studentId)}`, { method: "PUT", body });

export const getTimeDistribution = (classId: string) =>
  request<TimeDistribution>(`/classes/${encodeURIComponent(classId)}/distribution/time`);

export const listClasses = () => request<ClassSummary[]>("/classes");

export const getLoginOptions = () => request<LoginOptions>("/login/options");

export const getPending = (classId: string) =>
  request<PendingBaseline[]>(`/classes/${encodeURIComponent(classId)}/commitments/pending`);

export const decideBaseline = (
  classId: string,
  baselineId: string,
  body: { decision: "approved" | "rejected"; effectiveFromWeek?: number | null; message?: string | null },
) =>
  request<Baseline>(
    `/classes/${encodeURIComponent(classId)}/commitments/baselines/${encodeURIComponent(baselineId)}/decide`,
    { method: "POST", body },
  );

export const getChangeLog = (classId: string, studentId?: string) =>
  request<ChangeLogEntry[]>(
    `/classes/${encodeURIComponent(classId)}/commitments/change-log${studentId ? `?studentId=${encodeURIComponent(studentId)}` : ""}`,
  );

export const getWeeklyUpdates = (classId: string) =>
  request<StudentWeeklyUpdate[]>(`/classes/${encodeURIComponent(classId)}/commitments/weekly-updates`);

export const reverseWeeklyUpdate = (classId: string, updateId: string) =>
  request<Schemas["WeeklyUpdate"]>(
    `/classes/${encodeURIComponent(classId)}/commitments/weekly-updates/${encodeURIComponent(updateId)}/reverse`,
    { method: "POST" },
  );
