// Phase 2: My progress (student) against the seeded app.

const { test, expect } = require("@playwright/test");
const { loginAsInstructor, loginAsStudent } = require("./support/auth");
const { expectAccessible } = require("./support/axe");

test.describe("My progress", () => {
  test("shows the score range, the breakdown opens with the keyboard, and a week change updates the screen", async ({ page }) => {
    await loginAsStudent(page);
    await expect(page.getByRole("heading", { level: 2, name: "Your score range as of week 16" })).toBeVisible();
    await expect(page.locator(".big-score-range")).toHaveText("90-100"); // s01 is in the top score range at week 16
    await expect(page.getByText("Your score range", { exact: true })).toBeVisible();
    await expect(page.getByText("Final score range: 90-100")).toBeVisible(); // week 16 replaces the forecast

    // keyboard only: Tab to the week selector, choose week 7 (80-89 for s01), then open the breakdown.
    await page.getByLabel("Week", { exact: true }).focus();
    await page.getByLabel("Week", { exact: true }).selectOption("7");
    await expect(page.locator(".big-score-range")).toHaveText("80-89");
    await expect(page.getByText("1 points to 90-100")).toBeVisible();
    await expect(page.getByText(/likely$/)).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Where you may finish this term" })).toBeVisible();
    await expect(page.getByText(/^A projection from your scores so far this term/)).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.getByText("How your score range is worked out")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("table", { name: "Week 7" })).toBeVisible();
  });

  test("passes axe, closed and open", async ({ page }) => {
    await loginAsStudent(page);
    await expect(page.locator(".big-score-range")).toBeVisible();
    await expectAccessible(page, { label: "my progress", route: "/app/student" });
    await page.getByText("How your score range is worked out").click();
    await expect(page.getByRole("table", { name: /^Week / })).toBeVisible();
    await expectAccessible(page, { label: "my progress, breakdown open", route: "/app/student", state: "open", goto: false });
  });

  test("nothing overflows at 375 px with the breakdown open", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await loginAsStudent(page);
    await page.getByText("How your score range is worked out").click();
    await expect(page.getByRole("table", { name: "Week 16" })).toBeVisible();
    const widths = await page.evaluate(() => ({
      doc: document.documentElement.scrollWidth,
      view: document.documentElement.clientWidth,
    }));
    expect(widths.doc).toBeLessThanOrEqual(widths.view);
    await expectAccessible(page, { label: "my progress at 375 px, breakdown open", route: "/app/student", goto: false });
  });

  test("a week with a missing entry says 'Not recorded'", async ({ page }) => {
    await loginAsStudent(page);
    await page.getByLabel("Week", { exact: true }).selectOption("5"); // no project entry in week 5
    await page.getByText("How your score range is worked out").click();
    await expect(page.getByRole("table", { name: "Week 5" }).getByText("Not recorded")).toBeVisible();
  });
});
