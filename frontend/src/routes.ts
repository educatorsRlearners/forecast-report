import type { Role } from "./api/client";

// Every client route lives under /app/ so none equals a path in openapi.yaml.
export const ROUTES = {
  signIn: "/app/sign-in",
  student: "/app/student",
  instructor: "/app/instructor",
  present: "/app/instructor/present",
  advisor: "/app/advisor",
  studentCommitments: "/app/student/commitments",
  studentWeek: "/app/student/week",
  studentResources: "/app/student/resources",
  studentFocus: "/app/student/focus",
  instructorApprovals: "/app/instructor/approvals",
  instructorSettings: "/app/instructor/settings",
  instructorClass: "/app/instructor/class",
  instructorDigest: "/app/instructor/digest",
  instructorSupport: "/app/instructor/students/:studentId/support",
} as const;

/** One student's support report. `back` is the in-app page to return to. */
export function supportPath(studentId: string, params: { classId: string; week: number; back: string }): string {
  const path = ROUTES.instructorSupport.replace(":studentId", encodeURIComponent(studentId));
  return `${path}?class=${encodeURIComponent(params.classId)}&week=${params.week}&back=${encodeURIComponent(params.back)}`;
}

export function homeFor(role: Role): string {
  return ROUTES[role];
}

export const ROLE_LABEL: Record<Role, string> = {
  student: "Student",
  instructor: "Instructor",
  advisor: "Advisor",
};
