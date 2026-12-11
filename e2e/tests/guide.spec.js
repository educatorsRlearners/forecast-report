// Student Guide (#228): six plain pages with the student's own numbers, worked examples when numbers
// are missing or fail to load, axe in each state, and a keyboard-only pass over the contents list.

const { test, expect } = require("@playwright/test");
const { loginAsInstructor, loginAsStudent } = require("./support/auth");
const { expectAccessible } = require("./support/axe");

const PAGES = ["Credit hours", "Planning a week", "Office hours", "Reading your progress", "Using resources", "Glossary"];
const GUIDE = "/app/student/guide";

async function expectGuide(page) {
  await expect(page.getByRole("heading", { level: 1, name: "Guide" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(PAGES);
}

/** Press Tab until the target has focus, failing after a bounded number of stops. */
async function focusByTab(page, target, limit = 20) {
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error("The keyboard never reached the target link.");
}

test("a student opens the Guide from home and sees their own numbers", async ({ page }) => {
  await loginAsStudent(page);
  await page.getByRole("link", { name: "Guide", exact: true }).click();
  await expectGuide(page);
  await expect(page.getByText("This class: 3 credits × 2 hours = 6 hours a week.")).toBeVisible();
  await expect(page.getByText(/^All your classes: \d+ credits × 2 hours = \d+ hours a week\.$/)).toBeVisible();
  await expect(page.getByText(/^Your latest week on My week, week \d+, adds up to [\d.]+ hours\.$/)).toBeVisible();
  // The seeded demo date is past term end, so Reading your progress shows one card with the final score range.
  await expect(page.getByText(/^The term is over\. Your final score range is \d+-\d+\.$/)).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/You need [\d.]+ points|That is the top score range|Final score range:/);
  await expect(page.locator("main")).not.toContainText(/undefined|NaN|null/);
  await expectAccessible(page, { route: "/app/student/guide", label: "guide with the student's numbers" });
});

test("a keyboard-only pass reaches every contents link and page heading in order", async ({ page }) => {
  await loginAsStudent(page);
  for (const name of PAGES) {
    await page.goto(GUIDE);
    await expectGuide(page);
    await focusByTab(page, page.getByRole("navigation", { name: "Guide contents" }).getByRole("link", { name }));
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 2, name })).toBeFocused();
  }
});

test("a student whose commitments await approval is told so", async ({ page }) => {
  await loginAsStudent(page, "s03"); // pending baseline in the seed
  await page.goto(GUIDE);
  await expectGuide(page);
  await expect(
    page.getByText("Your instructor has not approved your commitments yet. Your own numbers will show here once they do."),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Add your commitments to see your own numbers." })).toHaveCount(0);
  await expectAccessible(page, { route: "/app/student/guide", state: "empty", label: "guide with commitments awaiting approval", goto: false });
});

test("the Guide keeps its text when the numbers fail to load", async ({ page }) => {
  await loginAsStudent(page);
  await page.route(/\/(me\/commitments|classes\/[^/]+\/(commitments\/settings|students\/[^/]+\/progress))/, (route) =>
    route.fulfill({ status: 500, contentType: "application/json", body: '{"message":"down"}' }),
  );
  await page.goto(GUIDE);
  await expectGuide(page);
  await expect(page.getByRole("alert")).toHaveText("Your own numbers could not be loaded, so the guide shows examples instead.");
  await expect(page.getByText("For example: 3 credits × 2 hours = 6 hours a week.")).toBeVisible();
  await expectAccessible(page, { route: "/app/student/guide", state: "error", label: "guide when the numbers fail", goto: false });
});

test("the study notice on My commitments opens the Credit hours page", async ({ page }) => {
  await loginAsStudent(page);
  await page.goto("/app/student/commitments");
  await page.getByTestId("study-expectation").getByRole("link", { name: "Read the Guide on credit hours" }).click();
  await expectGuide(page);
  await expect(page.getByRole("heading", { level: 2, name: "Credit hours" })).toBeFocused();
});

test("an instructor who opens the Guide is sent to their own home", async ({ page }) => {
  await loginAsInstructor(page);
  await page.goto(GUIDE);
  await expect(page.getByRole("heading", { level: 1, name: "You do not have access to this page" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText("credits ×");
  await expectAccessible(page, { route: "/app/student/guide", state: "403", label: "guide for an instructor", goto: false });
});
