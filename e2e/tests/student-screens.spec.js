// What a student sees, and what the API refuses to show them. Rosa Ibarra (s18)
// is seeded "At risk" and has not entered a baseline, so her pages are stable.

const { test, expect } = require("@playwright/test");
const { loginAsStudent } = require("./support/auth");

const STUDENT = { classId: "c1", studentId: "s18" };
const CLASSMATE_ID = "s07";

const asStudent = (studentId) => ({ headers: { Authorization: `Bearer ${studentId}` } });

// Skipped: this drives the old page, which is broken until the new frontend lands. Restored in #137.
test.describe("student screens", () => {
  test.fixme("a student gets their own three screens and none of the instructor's", async ({ page }) => {
    await loginAsStudent(page, STUDENT);

    const screens = page.getByRole("navigation", { name: "Screens" });
    for (const tab of ["My breakdown", "My standing", "My commitments"]) {
      await expect(screens.getByRole("button", { name: tab })).toBeVisible();
    }
    for (const tab of ["League table", "Risk digest", "Approvals"]) {
      await expect(screens.getByRole("button", { name: tab })).toHaveCount(0);
    }
  });

  test.fixme("My standing shows the student's level, the signals behind it and where to get help", async ({ page }) => {
    await loginAsStudent(page, STUDENT);
    await page.getByRole("button", { name: "My standing" }).click();

    await expect(page.getByText("Where you stand")).toBeVisible();
    await expect(page.getByText("At risk", { exact: true })).toBeVisible();
    await expect(page.getByText("Missed or low engagement")).toBeVisible();
    await expect(page.getByText(/Office hours are Tuesdays/)).toBeVisible();
    await expect(page.getByText(/never appears on the league table/)).toBeVisible();
  });

  test("the API gives a student only their own detail", async ({ request, baseURL }) => {
    const own = asStudent(STUDENT.studentId);

    // Another student's standing, risk record and commitments are refused.
    const refused = [
      `/me/standing?classId=c1&studentId=${CLASSMATE_ID}`,
      `/classes/c1/students/${CLASSMATE_ID}/risk`,
      `/me/commitments?classId=c1&studentId=${CLASSMATE_ID}`,
    ];
    for (const path of refused) {
      const res = await request.get(`${baseURL}${path}`, own);
      expect(res.status(), path).toBe(403);
    }
  });

  test("a student cannot reach instructor-only endpoints", async ({ request, baseURL }) => {
    const own = asStudent(STUDENT.studentId);
    for (const path of ["/instructor/digest", "/classes/c1/commitments/pending", "/classes/c1/risk-settings"]) {
      const res = await request.get(`${baseURL}${path}`, own);
      expect(res.status(), path).toBe(403);
    }
  });
});
