// Smoke tests for the React shell served by FastAPI from the built image:
// sign-in with the demo codes, role routing, the 403 and 404 screens, session
// persistence, keyboard use, and an axe check on every screen and state.

const { test, expect } = require("@playwright/test");
const { CODES, loginAsInstructor, loginAsStudent, signInWithCode, signOut } = require("./support/auth");
const { expectAccessible } = require("./support/axe");

test.describe("sign-in and roles", () => {
  test("the instructor signs in with a demo code and lands on the instructor home", async ({ page }) => {
    await loginAsInstructor(page);
    await expect(page).toHaveURL(/\/app\/instructor$/);
    await expect(page.getByText("Demo instructor")).toBeVisible();
    await expect(page).toHaveTitle("Instructor home | Forecast Report");
  });

  test("a student signs in with a demo code and lands on the student home", async ({ page }) => {
    await loginAsStudent(page);
    await expect(page).toHaveURL(/\/app\/student$/);
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveCount(1);
  });

  test("clicking a listed demo code signs in", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/app\/sign-in$/);
    await page.getByRole("button", { name: /^t01\b/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "My progress" })).toBeVisible();
  });

  test("a student opening the instructor route sees the 403 screen", async ({ page }) => {
    await loginAsStudent(page);
    await page.goto("/app/instructor");
    await expect(page.getByRole("heading", { level: 1, name: "You do not have access to this page" })).toBeVisible();
    await page.getByRole("link", { name: "Go to your home page" }).click();
    await expect(page).toHaveURL(/\/app\/student$/);
  });

  test("a reload on /app/student stays signed in", async ({ page }) => {
    await loginAsStudent(page);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "My progress" })).toBeVisible();
    expect(await page.evaluate(() => window.localStorage.length)).toBe(0);
  });

  test("Sign out returns to sign-in and ends the session", async ({ page }) => {
    await loginAsStudent(page);
    await signOut(page);
    await page.goto("/app/student");
    await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  });

  test("a signed-out visitor is sent to sign-in and returned to the requested route", async ({ page }) => {
    await page.goto("/app/instructor");
    await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
    await page.getByRole("textbox", { name: "Access code" }).fill(CODES.instructor);
    await page.getByRole("textbox", { name: "Access code" }).press("Enter");
    await expect(page.getByRole("heading", { level: 1, name: "Instructor home" })).toBeVisible();
    await expect(page).toHaveURL(/\/app\/instructor$/);
  });

  test("a bad code shows the error and keeps no session", async ({ page }) => {
    await signInWithCode(page, "not-a-code");
    await expect(page.getByText("That access code was not recognised")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
    expect(await page.evaluate(() => window.sessionStorage.length + window.localStorage.length)).toBe(0);
  });

  test("an empty code shows a field error", async ({ page }) => {
    await page.goto("/app/sign-in");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByText("Enter your access code.")).toBeVisible();
  });

  test("an unknown route shows the 404 screen and API routes still answer JSON", async ({ page, request }) => {
    await page.goto("/app/nowhere");
    await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
    const options = await request.get("/login/options");
    expect(options.ok()).toBeTruthy();
    expect(options.headers()["content-type"]).toContain("application/json");
    expect((await request.get("/assets/nope.js")).status()).toBe(404);
    const me = await request.get("/me", { headers: { Authorization: "Bearer i1" } });
    expect((await me.json()).role).toBe("instructor");
  });
});

test.describe("keyboard use", () => {
  test("the sign-in form is completable with Tab and Enter only", async ({ page }) => {
    await page.goto("/app/sign-in");
    await page.keyboard.press("Tab"); // skip link
    await page.keyboard.press("Tab"); // theme button
    await page.keyboard.press("Tab"); // access code
    await expect(page.getByRole("textbox", { name: "Access code" })).toBeFocused();
    await page.keyboard.type(CODES.student);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1, name: "My progress" })).toBeVisible();
    // The page heading takes focus after the route change.
    await expect(page.getByRole("heading", { level: 1, name: "My progress" })).toBeFocused();
  });

  test("the skip link is the first tab stop and moves focus to the main region", async ({ page }) => {
    await page.goto("/app/sign-in");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to main content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.locator("main")).toBeFocused();
  });

  test("keyboard focus shows the design system ring, not the browser default", async ({ page }) => {
    await page.goto("/app/sign-in");
    await page.keyboard.press("Tab"); // skip link
    await page.keyboard.press("Tab"); // theme button
    await page.keyboard.press("Tab"); // access code
    const ring = await page.getByRole("textbox", { name: "Access code" }).evaluate((el) => {
      const s = getComputedStyle(el);
      return { style: s.outlineStyle, width: s.outlineWidth };
    });
    // The DS ring is a 2px solid outline; the browser default is outline-style "auto".
    expect(ring).toEqual({ style: "solid", width: "2px" });
    await page.keyboard.press("Tab");
    const button = await page.getByRole("button", { name: "Sign in", exact: true }).evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(button).toBe("solid");
  });
});

test.describe("accessibility (axe, WCAG 2.0 to 2.2 A and AA)", () => {
  test("sign-in", async ({ page }) => {
    await expectAccessible(page, { route: "/app/sign-in" });
  });

  test("sign-in with an empty-code error", async ({ page }) => {
    await page.goto("/app/sign-in");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByText("Enter your access code.")).toBeVisible();
    await expectAccessible(page, { label: "sign-in, empty code error", route: "/app/sign-in", state: "error", goto: false });
  });

  test("sign-in with an unrecognised-code error", async ({ page }) => {
    await signInWithCode(page, "not-a-code");
    await expect(page.getByText("That access code was not recognised")).toBeVisible();
    await expectAccessible(page, { label: "sign-in, unrecognised code error", route: "/app/sign-in", state: "error", goto: false });
  });

  test("student home", async ({ page }) => {
    await loginAsStudent(page);
    await expectAccessible(page, { label: "student home", route: "/app/student" });
  });

  test("instructor home", async ({ page }) => {
    await loginAsInstructor(page);
    await expectAccessible(page, { label: "instructor home", route: "/app/instructor" });
  });

  test("advisor home (the backend has no advisor code yet, so /me is mocked)", async ({ page }) => {
    await page.route("**/me", (route) =>
      route.fulfill({ json: { role: "advisor", displayName: "Demo advisor", classIds: [] } }),
    );
    await signInWithCode(page, "mock-advisor");
    await expect(page.getByRole("heading", { level: 1, name: "Advisor home" })).toBeVisible();
    await expectAccessible(page, { label: "advisor home", route: "/app/advisor" });
  });

  test("403", async ({ page }) => {
    await loginAsStudent(page);
    await page.goto("/app/instructor");
    await expect(page.getByRole("heading", { level: 1, name: "You do not have access to this page" })).toBeVisible();
    await expectAccessible(page, { label: "403 screen", route: "/app/instructor", state: "403", goto: false });
  });

  test("404", async ({ page }) => {
    await expectAccessible(page, { route: "/app/nowhere" });
  });
});
