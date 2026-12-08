// Light and dark theme: the header button switches it, the choice survives a reload, a first visit follows
// the operating system, and the screens keep WCAG AA contrast in the dark theme.

const { test, expect } = require("@playwright/test");
const { loginAsInstructor, loginAsStudent } = require("./support/auth");
const { expectAccessible } = require("./support/axe");

const theme = (page) => page.evaluate(() => document.documentElement.dataset.theme);
const pageBackground = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test.describe("theme toggle", () => {
  test("switches, remembers the choice after a reload, and switches back", async ({ page }) => {
    await page.goto("/app/sign-in");
    expect(await theme(page)).toBe("light");
    const lightBackground = await pageBackground(page);

    await page.getByRole("button", { name: "Dark mode" }).click();
    expect(await theme(page)).toBe("dark");
    expect(await pageBackground(page)).not.toBe(lightBackground);

    await page.reload();
    expect(await theme(page)).toBe("dark");
    await expect(page.getByRole("button", { name: "Light mode" })).toBeVisible();

    await page.getByRole("button", { name: "Light mode" }).click();
    expect(await theme(page)).toBe("light");
    expect(await pageBackground(page)).toBe(lightBackground);
  });

  test("works from the keyboard", async ({ page }) => {
    await page.goto("/app/sign-in");
    await page.getByRole("button", { name: "Dark mode" }).focus();
    await page.keyboard.press("Enter");
    expect(await theme(page)).toBe("dark");
    await expect(page.getByRole("button", { name: "Light mode" })).toBeFocused();
  });
});

test.describe("first visit follows the operating system", () => {
  test.use({ colorScheme: "dark" });
  test("a dark system starts dark", async ({ page }) => {
    await page.goto("/app/sign-in");
    expect(await theme(page)).toBe("dark");
    await expect(page.getByRole("button", { name: "Light mode" })).toBeVisible();
  });
});

test.describe("dark theme contrast", () => {
  test.use({ colorScheme: "dark" });

  test("sign-in and the instructor screens pass axe", async ({ page }) => {
    await expectAccessible(page, { route: "/app/sign-in", label: "sign-in, dark" });
    await loginAsInstructor(page);
    expect(await theme(page)).toBe("dark");
    await expectAccessible(page, { goto: false, label: "instructor home, dark" });
    await expectAccessible(page, { route: "/app/instructor/class?class=c1&week=11", label: "class view, dark" });
    await expectAccessible(page, { route: "/app/instructor/digest?week=11", label: "digest, dark" });
    await expectAccessible(page, { route: "/app/instructor/approvals", label: "approvals, dark" });
    await expectAccessible(page, { route: "/app/instructor/students/s04/support?class=c1&week=11", label: "support report, dark" });
    await page.getByRole("button", { name: "Add a note" }).click();
    await expect(page.getByRole("dialog", { name: "Add a note" })).toBeVisible();
    await expectAccessible(page, { goto: false, label: "note dialog, dark" });
  });

  test("the student screens pass axe", async ({ page }) => {
    await loginAsStudent(page);
    await expectAccessible(page, { goto: false, label: "My progress, dark" });
    await expectAccessible(page, { route: "/app/student/week", label: "My week, dark" });
    await expectAccessible(page, { route: "/app/student/commitments", label: "My commitments, dark" });
    await expectAccessible(page, { route: "/app/student/resources", label: "Resources, dark" });
    await expectAccessible(page, { route: "/app/student/focus", label: "My focus, dark" });
  });
});
