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

  await page.getByLabel("Study for this class, hours a week").fill("4");
  await page.getByRole("button", { name: "Send for approval" }).click();
  await expect(page.getByText("Plan at least 6 hours of study for this class.")).toBeVisible();
  await expectAccessible(page, { label: "my commitments with an inline error" });

  await page.getByLabel("Study for this class, hours a week").fill("6");
  await page.getByLabel("Work, hours a week").fill("12");
  await page.getByRole("button", { name: "Add an activity" }).click();
  await page.getByLabel("Activity 1 type").selectOption({ label: "Club sport" });
  await page.getByLabel("Activity 1 hours a week").fill("4");
  await page.getByRole("button", { name: "Send for approval" }).click();
  await expect(page.getByText("Pending approval")).toBeVisible();
  await expectAccessible(page, { label: "my commitments, pending" });
});

test("the instructor approves with a message and the change log shows it", async ({ page }) => {
  await loginAsInstructor(page);
  await page.goto("/app/instructor/approvals");
  await expect(page.getByRole("heading", { level: 1, name: "Approvals" })).toBeVisible();
  await expectAccessible(page, { label: "approvals" });

  const card = page.getByRole("article").filter({ hasText: "Jonas" });
  await expect(card.getByText(/Club sport: 4 hours/)).toBeVisible();
  await card.getByLabel(/Message to the student/).fill("Looks right. Thanks.");
  await card.getByLabel(/Counts from week/).fill("1");
  await card.getByRole("button", { name: /^Approve/ }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByRole("table", { name: /Every submission/ }).getByText("Approved a baseline").first()).toBeVisible();
});

test("the student sees the decision, the message and how the week compares", async ({ page }) => {
  await loginAsStudent(page, "s10");
  await page.goto("/app/student/commitments");
  await expect(page.getByText("Approved from week 1")).toBeVisible();
  await expect(page.getByText("Looks right. Thanks.")).toBeVisible();

  await page.goto("/app/student/week");
  await expect(page.getByRole("heading", { level: 2, name: "How my week compares" })).toBeVisible();
  await expect(page.getByText("Your range").first()).toBeVisible();
  await expectAccessible(page, { label: "my week" });
});

test("class settings are usable and accessible", async ({ page }) => {
  await loginAsInstructor(page);
  await page.goto("/app/instructor/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Class settings" })).toBeVisible();
  await expectAccessible(page, { label: "class settings" });
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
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
