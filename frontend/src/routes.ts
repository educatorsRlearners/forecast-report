import type { Role } from "./api/client";

// Every client route lives under /app/ so none equals a path in openapi.yaml.
export const ROUTES = {
  signIn: "/app/sign-in",
  student: "/app/student",
  instructor: "/app/instructor",
  present: "/app/instructor/present",
  advisor: "/app/advisor",
} as const;

export function homeFor(role: Role): string {
  return ROUTES[role];
}

export const ROLE_LABEL: Record<Role, string> = {
  student: "Student",
  instructor: "Instructor",
  advisor: "Advisor",
};
