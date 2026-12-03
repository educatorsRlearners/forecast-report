import type { Role } from "./api/client";

// Demo access codes listed on the sign-in screen, labelled "demo only".
// They are a constant here, not scoring data. The advisor demo code arrives with #132.
export interface DemoCode {
  code: string;
  role: Role;
  description: string;
}

export const DEMO_CODES: readonly DemoCode[] = [
  { code: "i1", role: "instructor", description: "Instructor" },
  { code: "s01", role: "student", description: "Student in class c1" },
  { code: "t01", role: "student", description: "Student in class c2" },
];
