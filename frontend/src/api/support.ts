// Typed readers for the class view and the digest. The server derives every level and focus area.
import { request } from "./client";
import type { components } from "./schema";

export type ClassView = components["schemas"]["ClassView"];
export type ClassViewRow = components["schemas"]["ClassViewRow"];
export type SupportLevel = components["schemas"]["SupportLevel"];
export type StaffDigest = components["schemas"]["StaffDigest"];
export type DigestGroup = components["schemas"]["DigestGroup"];
export type DigestRow = components["schemas"]["DigestRow"];

const enc = encodeURIComponent;

export const getClassView = (classId: string, week: number, signal?: AbortSignal) =>
  request<ClassView>(`/classes/${enc(classId)}/students?week=${week}`, { signal });

export const getDigest = (week: number, signal?: AbortSignal) =>
  request<StaffDigest>(`/staff/digest?week=${week}`, { signal });
