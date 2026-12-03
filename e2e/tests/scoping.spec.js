// Scoping: a student sees only their own data, instructor-only endpoints
// refuse students, and the app keeps a student out of the instructor screens.
// Every request here is a read, so the seed is left as found.

const { test, expect } = require("@playwright/test");
const { CODES, loginAsStudent } = require("./support/auth");
const { expectAccessible } = require("./support/axe");

const asToken = (token) => ({ headers: { Authorization: `Bearer ${token}` } });

// s01 (Amara Okonkwo) and s02 are in class c1; t01 is in class c2.
const OWN = CODES.student;
const CLASSMATE = "s02";

const studentDetailPaths = (studentId) => [
  `/classes/c1/students/${studentId}/progress`,
  `/me/standing?classId=c1&studentId=${studentId}`,
  `/classes/c1/students/${studentId}/risk`,
  `/me/commitments?classId=c1&studentId=${studentId}`,
];

// openapi.yaml: these are instructor-only, so a student gets 403 and no token gets 401.
const INSTRUCTOR_ONLY = [
  "/instructor/digest",
  "/classes/c1/commitments/pending",
  "/classes/c1/commitments/weekly-updates",
  "/classes/c1/commitments/change-log",
  "/classes/c1/risk-settings",
];

test.describe("API scoping", () => {
  test("a student gets 200 for their own progress, standing, risk, and commitments", async ({ request }) => {
    for (const path of studentDetailPaths(OWN)) {
      expect((await request.get(path, asToken(OWN))).status(), path).toBe(200);
    }
  });

  test("a student gets 403 for another student's progress, standing, risk, and commitments", async ({ request }) => {
    for (const path of studentDetailPaths(CLASSMATE)) {
      expect((await request.get(path, asToken(OWN))).status(), path).toBe(403);
    }
  });

  test("a student in another class gets 403 for this class's student", async ({ request }) => {
    const res = await request.get(`/classes/c1/students/${OWN}/progress`, asToken(CODES.studentClass2));
    expect(res.status()).toBe(403);
  });

  test("instructor-only endpoints answer 403 to a student and 401 to no token", async ({ request }) => {
    for (const path of INSTRUCTOR_ONLY) {
      expect((await request.get(path, asToken(OWN))).status(), `${path} as a student`).toBe(403);
      expect((await request.get(path)).status(), `${path} with no token`).toBe(401);
    }
  });

  // The seeded instructor i1 teaches both classes, so no real class is off limits to i1.
  // openapi.yaml gives class routes a 404 for an unknown class, and the API answers 404.
  test("the instructor gets 404 for a class that does not exist, and 200 for their own", async ({ request }) => {
    for (const path of ["/classes/c9/risk-settings", "/classes/c9/commitments/pending", "/classes/c9/students/s01/progress"]) {
      expect((await request.get(path, asToken(CODES.instructor))).status(), path).toBe(404);
    }
    expect((await request.get("/classes/c2/risk-settings", asToken(CODES.instructor))).status()).toBe(200);
  });
});

test.describe("screen scoping", () => {
  test("a student opening the instructor home sees the access screen and no instructor content", async ({ page }) => {
    await loginAsStudent(page);
    await page.goto("/app/instructor");
    await expect(page.getByRole("heading", { level: 1, name: "You do not have access to this page" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Instructor home" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Present band counts" })).toHaveCount(0);
    await expectAccessible(page, { label: "403 screen" });
    await page.getByRole("link", { name: "Go to your home page" }).click();
    await expect(page).toHaveURL(/\/app\/student$/);
    await expect(page.getByRole("heading", { level: 1, name: "My progress" })).toBeVisible();
  });

  test("a student opening Present mode is redirected to the student home", async ({ page }) => {
    await loginAsStudent(page);
    await page.goto("/app/instructor/present");
    await expect(page).toHaveURL(/\/app\/student$/);
    await expect(page.getByRole("heading", { level: 1, name: "My progress" })).toBeVisible();
    await expect(page.getByText(/Class bands as of week/)).toHaveCount(0);
    await expectAccessible(page, { label: "student home after the Present mode redirect" });
  });
});
