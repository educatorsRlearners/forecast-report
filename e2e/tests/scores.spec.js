// Phase 2: My progress (student) and Present mode (instructor) against the seeded app.

const { test, expect } = require("@playwright/test");
const { loginAsInstructor, loginAsStudent } = require("./support/auth");
const { expectAccessible } = require("./support/axe");

test.describe("My progress", () => {
  test("shows the band, the breakdown opens with the keyboard, and a week change updates the screen", async ({ page }) => {
    await loginAsStudent(page);
    await expect(page.getByRole("heading", { level: 2, name: "Your band as of week 16" })).toBeVisible();
    await expect(page.locator(".big-band")).toHaveText("90-100"); // s01 is in the top band at week 16
    await expect(page.getByText("Your band", { exact: true })).toBeVisible();
    await expect(page.getByText("Final band: 90-100")).toBeVisible(); // week 16 replaces the forecast

    // keyboard only: Tab to the week selector, choose week 7 (80-89 for s01), then open the breakdown.
    await page.getByLabel("Week", { exact: true }).focus();
    await page.getByLabel("Week", { exact: true }).selectOption("7");
    await expect(page.locator(".big-band")).toHaveText("80-89");
    await expect(page.getByText("1 points to 90-100")).toBeVisible();
    await expect(page.getByText(/likely$/)).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Where you may finish this term" })).toBeVisible();
    await expect(page.getByText(/^A projection from your scores so far this term/)).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.getByText("How your band is worked out")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("table", { name: "Week 7" })).toBeVisible();
  });

  test("passes axe, closed and open", async ({ page }) => {
    await loginAsStudent(page);
    await expect(page.locator(".big-band")).toBeVisible();
    await expectAccessible(page, { label: "my progress", route: "/app/student" });
    await page.getByText("How your band is worked out").click();
    await expectAccessible(page, { label: "my progress, breakdown open", route: "/app/student" });
  });

  test("nothing overflows at 375 px with the breakdown open", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await loginAsStudent(page);
    await page.getByText("How your band is worked out").click();
    await expect(page.getByRole("table", { name: "Week 16" })).toBeVisible();
    const widths = await page.evaluate(() => ({
      doc: document.documentElement.scrollWidth,
      view: document.documentElement.clientWidth,
    }));
    expect(widths.doc).toBeLessThanOrEqual(widths.view);
    await expectAccessible(page, { label: "my progress at 375 px, breakdown open", route: "/app/student" });
  });

  test("a week with a missing entry says 'Not recorded'", async ({ page }) => {
    await loginAsStudent(page);
    await page.getByLabel("Week", { exact: true }).selectOption("5"); // no project entry in week 5
    await page.getByText("How your band is worked out").click();
    await expect(page.getByRole("table", { name: "Week 5" }).getByText("Not recorded")).toBeVisible();
  });
});

test.describe("Present mode", () => {
  test("shows large band counts only, and the keys work", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await loginAsInstructor(page);
    await page.getByRole("link", { name: "Present band counts" }).first().click();
    await expect(page).toHaveURL(/\/app\/instructor\/present\?class=c1/);
    await expect(page.getByRole("heading", { level: 1, name: "Class bands as of week 16" })).toBeVisible();

    await expect(page.locator(".band-label").first()).toBeVisible();
    const sizes = await page.evaluate(() => ({
      label: parseFloat(getComputedStyle(document.querySelector(".band-label")).fontSize),
      count: parseFloat(getComputedStyle(document.querySelector(".band-count")).fontSize),
    }));
    expect(sizes.label).toBeGreaterThanOrEqual(48);
    expect(sizes.count).toBeGreaterThanOrEqual(40);

    await expect(page.getByText("PHYS 204 · Mechanics")).toBeVisible();
    const text = await page.locator("body").innerText();
    expect(text).not.toMatch(/Amara|forecast|hours|support|resource|advisor|Demo instructor/i);

    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("heading", { level: 1, name: "Class bands as of week 15" })).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight"); // stops at week 16
    await expect(page.getByRole("heading", { level: 1, name: "Class bands as of week 16" })).toBeVisible();
    await expectAccessible(page, { label: "present mode", route: "/app/instructor/present?class=c1" });
    await page.keyboard.press("p");
    await expect(page.getByRole("heading", { level: 1, name: "Instructor home" })).toBeVisible();
  });

  test("a student opening Present mode lands on their own home", async ({ page }) => {
    await loginAsStudent(page);
    await page.goto("/app/instructor/present?class=c1");
    await expect(page.getByRole("heading", { level: 1, name: "My progress" })).toBeVisible();
    await expect(page).toHaveURL(/\/app\/student$/);
  });
});
