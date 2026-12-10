// Commitments (#129): a student sends a baseline, the instructor approves it with a message,
// the student sees the decision, and the new screens pass axe and work from the keyboard.

const { test, expect } = require("@playwright/test");
const { loginAsInstructor, loginAsStudent } = require("./support/auth");
const { expectAccessible } = require("./support/axe");

test.describe.configure({ mode: "serial" });

test("a student sends a baseline and sees it pending", async ({ page }) => {
  await loginAsStudent(page, "s10");
  await page.goto("/app/student/commitments");
  await expect(page.getByRole("heading", { level: 1, name: "My commitments" })).toBeVisible();
  await expect(page.getByText(/expects at least 6 hours of study a week/)).toBeVisible();
  // Jonas's registrar schedule is 18 credits: 15 in other classes, so at least 30 hours of study for them.
  await expect(page.getByText("You are expected to study for all of your classes, not only this one.")).toBeVisible();
  await expect(page.getByText(/registered for 18 credits/)).toBeVisible();
  await expect(page.getByTestId("registrar-classes")).toContainText("STAT 220 · Statistics: 4 credits, 4 hours of class a week");
  await expect(page.getByText("You have not entered your commitments yet.")).toBeVisible();
  await expectAccessible(page, { label: "my commitments, empty form", route: "/app/student/commitments", state: "empty", goto: false });

  // Study hours start at the minimum (2 hours a credit) and cannot be set lower.
  await expect(page.getByLabel("Study for this class, hours a week")).toHaveValue("6");
  await expect(page.getByLabel("Study for other classes, hours a week")).toHaveValue("30");
  await page.getByLabel("Study for this class, hours a week").fill("4");
  await page.getByLabel("Work, hours a week").focus();
  await expect(page.getByLabel("Study for this class, hours a week")).toHaveValue("6");

  await page.getByLabel("Work, hours a week").fill("95");
  await page.getByRole("button", { name: "Send for approval" }).click();
  await expect(page.getByLabel("Work, hours a week")).toBeFocused();
  await expectAccessible(page, { label: "my commitments with an inline error", route: "/app/student/commitments", state: "error", goto: false });

  await page.getByLabel("Work, hours a week").fill("12");
  await page.getByRole("button", { name: "Add an activity" }).click();
  await page.getByLabel("Activity 1 type").selectOption({ label: "Club sport" });
  await page.getByLabel("Activity 1 hours a week").fill("4");
  await page.getByRole("button", { name: "Send for approval" }).click();
  await expect(page.getByText("Pending approval")).toBeVisible();
  await expect(page.getByText("Sent. Your instructor will decide on it.")).toBeFocused();
  await expectAccessible(page, { label: "my commitments, pending" });
});

test("the instructor approves with a message and the change log shows it", async ({ page }) => {
  await loginAsInstructor(page);
  await page.goto("/app/instructor/approvals");
  await expect(page.getByRole("heading", { level: 1, name: "Approvals" })).toBeVisible();
  await expectAccessible(page, { label: "approvals", route: "/app/instructor/approvals" });

  const card = page.getByRole("article").filter({ hasText: "Jonas" });
  await expect(card.getByText(/Club sport: 4 hours/)).toBeVisible();
  await card.getByLabel(/Message to the student/).fill("Looks right. Thanks.");
  await card.getByLabel(/Counts from week/).fill("1");
  await card.getByRole("button", { name: /^Approve/ }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByRole("table", { name: /Every submission/ }).getByText("Approved a baseline").first()).toBeVisible();
});

test("the change log uses readable labels for the real API payload, and fits at 375 px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await loginAsInstructor(page);
  await page.goto("/app/instructor/approvals");
  const log = page.getByRole("table", { name: /Every submission/ });
  await expect(log.getByText("Approved a baseline").first()).toBeVisible();
  await expect(log.getByText("Work: 12\u00a0h").first()).toBeVisible();
  await expect(log.getByText("Child care: 0\u00a0h").first()).toBeVisible();
  await expect(log.getByText("Elder care: 0\u00a0h").first()).toBeVisible();
  await expect(log.getByText("Study, this class: 6\u00a0h").first()).toBeVisible();
  await expect(log.getByText("Study, other classes: 30\u00a0h").first()).toBeVisible();
  await expect(log.getByText("Counts from week 1").first()).toBeVisible();
  const text = await log.innerText();
  expect(text).not.toMatch(/_|hours|childcare|eldercare|study this|study other|w\d/i);
  const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, view: document.documentElement.clientWidth }));
  expect(widths.doc).toBeLessThanOrEqual(widths.view);
  await expectAccessible(page, { label: "change log at 375 px" });
});

test("the student sees the decision, the message and how the week compares", async ({ page }) => {
  await loginAsStudent(page, "s10");
  await page.goto("/app/student/commitments");
  await expect(page.getByText("Approved from week 1")).toBeVisible();
  await expect(page.getByText("Looks right. Thanks.")).toBeVisible();

  await page.goto("/app/student/week");
  await expect(page.getByRole("heading", { level: 2, name: "How my week compares" })).toBeVisible();
  await expect(page.getByText("Your range").first()).toBeVisible();
  await expectAccessible(page, { label: "my week", route: "/app/student/week" });
});

test("class settings are usable and accessible", async ({ page }) => {
  await loginAsInstructor(page);
  await page.goto("/app/instructor/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Class settings" })).toBeVisible();
  await expectAccessible(page, { label: "class settings", route: "/app/instructor/settings" });
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
});

test("class settings show a plain inline message for credits above 10", async ({ page }) => {
  await loginAsInstructor(page);
  await page.goto("/app/instructor/settings");
  const credits = page.getByLabel("Credits", { exact: true });
  const original = await credits.inputValue();
  await credits.fill("11");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Credits can be at most 10.")).toBeVisible();
  await expect(credits).toHaveAttribute("aria-invalid", "true");
  await expect(credits).toBeFocused();
  await expect(page.locator("body")).not.toContainText("less_than_equal");
  await expectAccessible(page, { label: "class settings with an inline error", route: "/app/instructor/settings", state: "error", goto: false });
  await credits.fill(original);
});

test("a bad effective week is explained next to its field", async ({ page }) => {
  await loginAsInstructor(page);
  await page.goto("/app/instructor/approvals");
  await expect(page.getByRole("heading", { level: 1, name: "Approvals" })).toBeVisible();
  const week = page.getByLabel(/Counts from week/).first();
  if ((await page.getByLabel(/Counts from week/).count()) === 0) return; // nothing waiting
  await week.fill("99");
  await expect(week).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Enter a whole week from 1 to 16.").first()).toBeVisible();
  await expect(page.locator("body")).not.toContainText("effectiveFromWeek");
});

test("a student sees not ready yet while the instructor has not set credits", async ({ page, browser }) => {
  const instructor = await browser.newPage();
  await loginAsInstructor(instructor);
  await instructor.goto("/app/instructor/settings");
  const credits = instructor.getByLabel("Credits", { exact: true });
  const original = await credits.inputValue();
  try {
    await credits.fill("");
    await instructor.getByRole("button", { name: "Save settings" }).click();
    await expect(instructor.getByText("Saved.")).toBeVisible();

    await loginAsStudent(page, "s10");
    await page.goto("/app/student/commitments");
    await expect(page.getByText(/Not ready yet/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Send for approval" })).toHaveCount(0);
    await expectAccessible(page, { label: "my commitments, not ready yet" });
    await page.setViewportSize({ width: 375, height: 800 });
    const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, view: document.documentElement.clientWidth }));
    expect(widths.doc).toBeLessThanOrEqual(widths.view);
  } finally {
    await instructor.goto("/app/instructor/settings");
    await instructor.getByLabel("Credits", { exact: true }).fill(original);
    await instructor.getByRole("button", { name: "Save settings" }).click();
    await expect(instructor.getByText("Saved.")).toBeVisible();
    await instructor.close();
  }
});

test("text inputs fill their column on class settings", async ({ page }) => {
  await loginAsInstructor(page);
  await page.goto("/app/instructor/settings");
  const name = page.getByLabel("Activity type 1 name");
  const box = await name.boundingBox();
  const form = await page.getByRole("form", { name: "Commitment settings" }).boundingBox();
  expect(box.width).toBeGreaterThan(form.width * 0.6);
});

test.describe("at 375 px nothing overflows", () => {
  const noOverflow = async (page) => {
    const widths = await page.evaluate(() => ({
      doc: document.documentElement.scrollWidth,
      view: document.documentElement.clientWidth,
    }));
    expect(widths.doc).toBeLessThanOrEqual(widths.view);
  };

  test("student screens", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await loginAsStudent(page, "s10");
    for (const [route, heading] of [["/app/student/commitments", "My commitments"], ["/app/student/week", "My week"]]) {
      await page.goto(route);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await noOverflow(page);
      await expectAccessible(page, { label: `${heading} at 375 px` });
    }
  });

  test("instructor screens", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await loginAsInstructor(page);
    for (const [route, heading] of [["/app/instructor/approvals", "Approvals"], ["/app/instructor/settings", "Class settings"]]) {
      await page.goto(route);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await noOverflow(page);
      await expectAccessible(page, { label: `${heading} at 375 px` });
    }
  });
});
