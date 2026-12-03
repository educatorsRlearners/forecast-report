// Typed calls for resources, referrals, My focus and the show_focus switch. They all go through request().
import { request } from "./client";
import type { components } from "./schema";

type Schemas = components["schemas"];
export type MyResources = Schemas["MyResources"];
export type ResourceView = Schemas["ResourceView"];
export type ReferredResource = Schemas["ReferredResource"];
export type SuggestionGroup = Schemas["SuggestionGroup"];
export type Referral = Schemas["Referral"];
export type MyFocus = Schemas["MyFocus"];
export type ClassSettings = Schemas["ClassSettings"];

const enc = encodeURIComponent;

export const getMyResources = (signal?: AbortSignal) => request<MyResources>("/me/resources", { signal });

export const listClassResources = (classId: string, signal?: AbortSignal) =>
  request<ResourceView[]>(`/classes/${enc(classId)}/resources`, { signal });

export const addReferrals = (classId: string, studentId: string, body: { resource_ids: string[]; message: string | null }) =>
  request<Referral[]>(`/classes/${enc(classId)}/students/${enc(studentId)}/referrals`, { method: "POST", body });

export const listReferrals = (classId: string, studentId: string, signal?: AbortSignal) =>
  request<Referral[]>(`/classes/${enc(classId)}/students/${enc(studentId)}/referrals`, { signal });

export const getMyFocus = (signal?: AbortSignal) => request<MyFocus>("/me/focus", { signal });

export const acknowledgeGoalMet = (factor: string) =>
  request<void>(`/me/focus/acknowledge?factor=${enc(factor)}`, { method: "POST" });

export const getClassSettings = (classId: string, signal?: AbortSignal) =>
  request<ClassSettings>(`/classes/${enc(classId)}/settings`, { signal });

export const setShowFocus = (classId: string, showFocus: boolean) =>
  request<ClassSettings>(`/classes/${enc(classId)}/settings`, { method: "PATCH", body: { show_focus: showFocus } });
