// No screen ranks students, uses a banned word, or shows another student's name.
// Read-only, so the seed is left as found.

const { test, expect } = require("@playwright/test");
const { CODES, loginAsInstructor, loginAsStudent } = require("./support/auth");
const { expectAccessible } = require("./support/axe");

// Ranking words (spec section 1) and the wording rules (spec section 15).
const BANNED = [
  /\brank(s|ed|ing|ings)?\b/i,
  /\bleaderboard\b/i,
  /\bpodium\b/i,
  /\badjusted\s+score\b/i,
  /\bcommitment\s+factor\b/i,
  /\brisk\b/i,
  /\bat\s+risk\b/i,
  /\bflagged\b/i,
  /\bfailing\b/i,
  /\bweak\b/i,
  /\bpoor\b/i,
  /\battempted\b/i,
  /\blazy\b/i,
  /\bbehind\b/i,
];

// Seeded classmates of s01 and students of the other class, with nicknames.
const OTHER_STUDENTS = ["Ben Halvorsen", "Benno", "Rosa Ibarra", "Cleo Marchetti", "Camila Duarte", "Adaeze Nwosu"];

const bodyText = (page) => page.locator("body").innerText();

async function expectNoBannedWords(page, where) {
  const text = await bodyText(page);
  for (const word of BANNED) expect(text, `${where} matches ${word}`).not.toMatch(word);
}

async function expectNoOtherStudents(page, where) {
  const text = await bodyText(page);
  for (const name of OTHER_STUDENTS) expect(text, `${where} shows ${name}`).not.toContain(name);
}

/** Press Tab until the target has focus, failing after a bounded number of stops. */
async function focusByTab(page, target, limit = 40) {
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return;
  }
  throw new Error("The keyboard never reached the target control.");
}

test.describe("no ranking", () => {
  test("sign-in", async ({ page }) => {
    await page.goto("/app/sign-in");
    await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
    await expectNoBannedWords(page, "sign-in");
    await expectAccessible(page, { label: "sign-in" });
  });

  test("My progress shows no banned word and no other student's name", async ({ page }) => {
    await loginAsStudent(page);
    await page.getByText("How your score range is worked out").click();
    await expect(page.getByRole("table").first()).toBeVisible();
    await expectNoBannedWords(page, "My progress");
    await expectNoOtherStudents(page, "My progress");
    await expectAccessible(page, { label: "My progress" });
  });

  test("instructor home", async ({ page }) => {
    await loginAsInstructor(page);
    await expect(page.getByRole("link", { name: "Class view" }).first()).toBeVisible();
    await expectNoBannedWords(page, "instructor home");
    await expectAccessible(page, { label: "instructor home" });
  });
});

test.describe("keyboard only", () => {
  test("sign-in, My progress, and the class view work with the keyboard alone", async ({ page }) => {
    // Student: Tab to the access code, type, Enter.
    await page.goto("/app/sign-in");
    await page.keyboard.press("Tab"); // skip link
    await page.keyboard.press("Tab"); // theme button
    await page.keyboard.press("Tab"); // access code
    await expect(page.getByRole("textbox", { name: "Access code" })).toBeFocused();
    await page.keyboard.type(CODES.student);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1, name: "My progress" })).toBeFocused();
    await focusByTab(page, page.getByRole("button", { name: "Sign out" }));
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();

    // Instructor: sign in, Tab to the Class view link, Enter.
    await focusByTab(page, page.getByRole("textbox", { name: "Access code" }));
    await page.keyboard.type(CODES.instructor);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1, name: "Instructor home" })).toBeFocused();
    await focusByTab(page, page.getByRole("link", { name: "Class view" }).first());
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1, name: "Class view" })).toBeFocused();
  });
});
