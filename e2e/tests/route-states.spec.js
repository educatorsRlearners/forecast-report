// Per-route axe states (#171): every state listed for a route in e2e/axe-route-required-states.json has an axe
// check here or in the spec that already reaches it. States the seed cannot reach are produced by stubbing the
// page's own API response with page.route; no app code or seed data changes.
//
// `loading` holds the page's own request until the check has run, then lets it through, so the check sees the
// page's Loading message and not the role guard's (the guard has already finished: the page sent its request).

const { test, expect } = require("@playwright/test");
const { loginAsInstructor, loginAsStudent } = require("./support/auth");
const { expectAccessible } = require("./support/axe");

const EMPTY_DIGEST = "No students need a check-in this week";

/** Match only the app's API calls (fetch) to `pathname`, never a page load. */
const api = (pathname) => (url) => url.pathname === pathname;
const isFetch = (route) => ["fetch", "xhr"].includes(route.request().resourceType());

/** Hold the page's request to `pathname`. Returns `requested` (the page sent it) and `release` (let it through). */
async function hold(page, pathname) {
  let release;
  let sent;
  const gate = new Promise((resolve) => (release = resolve));
  const requested = new Promise((resolve) => (sent = resolve));
  await page.route(api(pathname), async (route) => {
    if (!isFetch(route)) return route.fallback();
    sent();
    await gate;
    await route.continue().catch(() => {});
  });
  return { requested, release };
}

/** Answer the page's request to `pathname` with an HTTP error. */
async function fail(page, pathname, status = 500) {
  await page.route(api(pathname), (route) =>
    isFetch(route) ? route.fulfill({ status, json: { message: `Stubbed ${status} for #171` } }) : route.fallback(),
  );
}

/** Answer the page's request to `pathname` with the real response, changed by `edit`. */
async function edit(page, pathname, change) {
  await page.route(api(pathname), async (route) => {
    if (!isFetch(route)) return route.fallback();
    const response = await route.fetch();
    await route.fulfill({ response, json: change(await response.json()) });
  });
}

/** Wait for the held request, then check the page's Loading message is on screen. */
async function expectPageLoading(page, held) {
  await held.requested;
  await expect(page.getByRole("status").filter({ hasText: /^Loading$/ }).first()).toBeVisible();
}

// The queries on these screens keep react-query's default of three retries, so a failure shows after about 7 s.
const RETRIED = { timeout: 20_000 };

test.describe("student screens", () => {
  test.beforeEach(async ({ page }) => {
    await loginAsStudent(page);
  });

  test("my progress: loading", async ({ page }) => {
    const held = await hold(page, "/classes/c1/students/s01/progress");
    await page.goto("/app/student");
    await expect(page.getByRole("heading", { level: 1, name: "My progress" })).toBeVisible();
    await expectPageLoading(page, held);
    await expectAccessible(page, { route: "/app/student", state: "loading", goto: false, label: "my progress, loading" });
    held.release();
    await expect(page.locator(".big-score-range")).toBeVisible();
  });

  test("my progress: error", async ({ page }) => {
    await fail(page, "/classes/c1/students/s01/progress");
    await page.goto("/app/student");
    await expect(page.getByText("Your progress could not be loaded.", { exact: false })).toBeVisible();
    await expectAccessible(page, { route: "/app/student", state: "error", goto: false, label: "my progress, load failed" });
  });

  test("my progress: empty (no score yet)", async ({ page }) => {
    await edit(page, "/classes/c1/students/s01/progress", (body) => ({ ...body, scoreRange: null, gap: null, movement: null }));
    await page.goto("/app/student");
    await expect(page.locator(".big-score-range")).toHaveText("No score yet");
    await expectAccessible(page, { route: "/app/student", state: "empty", goto: false, label: "my progress, no score yet" });
  });

  test("my commitments: loading", async ({ page }) => {
    const held = await hold(page, "/me/commitments");
    await page.goto("/app/student/commitments");
    await expectPageLoading(page, held);
    await expectAccessible(page, { route: "/app/student/commitments", state: "loading", goto: false, label: "my commitments, loading" });
    held.release();
    await expect(page.getByRole("heading", { level: 1, name: "My commitments" })).toBeVisible();
  });

  test("my week: loading", async ({ page }) => {
    const held = await hold(page, "/me/commitments");
    await page.goto("/app/student/week");
    await expectPageLoading(page, held);
    await expectAccessible(page, { route: "/app/student/week", state: "loading", goto: false, label: "my week, loading" });
    held.release();
    await expect(page.getByRole("heading", { level: 1, name: "My week" })).toBeVisible();
  });

  test("my week: error", async ({ page }) => {
    await fail(page, "/me/commitments");
    await page.goto("/app/student/week");
    await expect(page.getByText("Your week could not be loaded.", { exact: false })).toBeVisible(RETRIED);
    await expectAccessible(page, { route: "/app/student/week", state: "error", goto: false, label: "my week, load failed" });
  });

  test("resources: loading", async ({ page }) => {
    const held = await hold(page, "/me/resources");
    await page.goto("/app/student/resources");
    await expectPageLoading(page, held);
    await expectAccessible(page, { route: "/app/student/resources", state: "loading", goto: false, label: "resources, loading" });
    held.release();
    await expect(page.getByRole("heading", { level: 1, name: "Resources" })).toBeVisible();
  });

  test("resources: error", async ({ page }) => {
    await fail(page, "/me/resources");
    await page.goto("/app/student/resources");
    await expect(page.getByText("Resources could not be loaded.", { exact: false })).toBeVisible();
    await expectAccessible(page, { route: "/app/student/resources", state: "error", goto: false, label: "resources, load failed" });
  });

  test("resources: empty, with both disclosures open", async ({ page }) => {
    await edit(page, "/me/resources", (body) => ({ ...body, directory: [], suggestedByInstructor: [], suggestedForYou: [] }));
    await page.goto("/app/student/resources");
    await page.getByText("Suggested for you").click();
    await page.getByText("Resource directory").click();
    await expect(page.getByText("Your instructor has not suggested anything yet.")).toBeVisible();
    await expect(page.getByText("There are no suggestions for you right now.", { exact: false })).toBeVisible();
    await expect(page.getByText("There are no resources listed yet.")).toBeVisible();
    await expectAccessible(page, { route: "/app/student/resources", state: "empty", goto: false, label: "resources, nothing listed" });
  });

  test("resources: Suggested for you open", async ({ page }) => {
    await page.goto("/app/student/resources");
    const summary = page.locator("summary", { hasText: "Suggested for you" });
    await summary.click();
    await expect(summary.locator("xpath=..")).toHaveAttribute("open", "");
    await expectAccessible(page, { route: "/app/student/resources", state: "open-suggested-for-you", goto: false, label: "resources, Suggested for you open" });
  });

  test("resources: Resource directory open", async ({ page }) => {
    await page.goto("/app/student/resources");
    const summary = page.locator("summary", { hasText: "Resource directory" });
    await summary.click();
    await expect(page.getByLabel("Search resources")).toBeVisible();
    await expectAccessible(page, { route: "/app/student/resources", state: "open-directory", goto: false, label: "resources, Resource directory open" });
  });

  test("my focus: loading", async ({ page }) => {
    const held = await hold(page, "/me/focus");
    await page.goto("/app/student/focus");
    await expectPageLoading(page, held);
    await expectAccessible(page, { route: "/app/student/focus", state: "loading", goto: false, label: "my focus, loading" });
    held.release();
    await expect(page.getByRole("heading", { level: 1, name: "My focus" })).toBeVisible();
  });

  test("my focus: error", async ({ page }) => {
    await fail(page, "/me/focus");
    await page.goto("/app/student/focus");
    await expect(page.getByText("My focus could not be loaded.", { exact: false })).toBeVisible();
    await expectAccessible(page, { route: "/app/student/focus", state: "error", goto: false, label: "my focus, load failed" });
  });

  test("my focus: empty (switched on, no strengths, no focus area)", async ({ page }) => {
    await edit(page, "/me/focus", () => ({ enabled: true, strengths: [] }));
    await page.goto("/app/student/focus");
    await expect(page.getByText("No focus area: all on track")).toBeVisible();
    await expect(page.getByText("Your strengths will show here", { exact: false })).toBeVisible();
    await expectAccessible(page, { route: "/app/student/focus", state: "empty", goto: false, label: "my focus, nothing yet" });
  });
});

test.describe("instructor screens", () => {
  test.beforeEach(async ({ page }) => {
    await loginAsInstructor(page);
  });

  test("instructor home: error", async ({ page }) => {
    await fail(page, "/classes");
    await page.goto("/app/instructor");
    await expect(page.getByText("Your classes could not be loaded.")).toBeVisible();
    await expectAccessible(page, { route: "/app/instructor", state: "error", goto: false, label: "instructor home, classes failed" });
  });

  test("approvals: loading", async ({ page }) => {
    const held = await hold(page, "/classes");
    await page.goto("/app/instructor/approvals");
    await expectPageLoading(page, held);
    await expectAccessible(page, { route: "/app/instructor/approvals", state: "loading", goto: false, label: "approvals, loading" });
    held.release();
    await expect(page.getByRole("heading", { level: 1, name: "Approvals" })).toBeVisible();
  });

  test("approvals: error", async ({ page }) => {
    await fail(page, "/classes/c1/commitments/pending");
    await page.goto("/app/instructor/approvals");
    await expect(page.getByText("The queue could not be loaded.")).toBeVisible(RETRIED);
    await expectAccessible(page, { route: "/app/instructor/approvals", state: "error", goto: false, label: "approvals, queue failed" });
  });

  test("approvals: empty", async ({ page }) => {
    await edit(page, "/classes/c1/commitments/pending", () => []);
    await edit(page, "/classes/c1/commitments/weekly-updates", () => []);
    await edit(page, "/classes/c1/commitments/change-log", () => []);
    await page.goto("/app/instructor/approvals");
    await expect(page.getByText("Nothing is waiting for a decision.")).toBeVisible();
    await expect(page.getByText("No weekly changes to review.")).toBeVisible();
    await expect(page.getByText("No changes yet.")).toBeVisible();
    await expectAccessible(page, { route: "/app/instructor/approvals", state: "empty", goto: false, label: "approvals, nothing to review" });
  });

  test("approvals: a reverse confirmation open", async ({ page }) => {
    await page.goto("/app/instructor/approvals");
    const reverse = page.getByRole("button", { name: /^Reverse / }).first();
    await expect(reverse).toBeVisible();
    await reverse.click();
    const confirm = page.getByRole("group", { name: /^Confirm reversing / });
    await expect(confirm).toBeVisible();
    await expectAccessible(page, { route: "/app/instructor/approvals", state: "open", goto: false, label: "approvals, reverse confirmation open" });
    // Keep the change: the seed is left as it was.
    await confirm.getByRole("button", { name: /^Keep / }).click();
    await expect(confirm).toHaveCount(0);
  });

  test("class settings: loading", async ({ page }) => {
    const held = await hold(page, "/classes/c1/commitments/settings");
    await page.goto("/app/instructor/settings");
    await expectPageLoading(page, held);
    await expectAccessible(page, { route: "/app/instructor/settings", state: "loading", goto: false, label: "class settings, loading" });
    held.release();
    await expect(page.getByRole("heading", { level: 1, name: "Class settings" })).toBeVisible();
  });

  test("class view: loading", async ({ page }) => {
    const held = await hold(page, "/classes/c1/students");
    await page.goto("/app/instructor/class?class=c1&week=11");
    await expect(page.getByRole("heading", { level: 1, name: "Class view" })).toBeVisible();
    await expectPageLoading(page, held);
    await expectAccessible(page, { route: "/app/instructor/class", state: "loading", goto: false, label: "class view, loading" });
    held.release();
    await expect(page.getByRole("table").first()).toBeVisible();
  });

  test("class view: error", async ({ page }) => {
    await fail(page, "/classes/c1/students");
    await page.goto("/app/instructor/class?class=c1&week=11");
    await expect(page.getByText("The class view could not be loaded.")).toBeVisible();
    await expectAccessible(page, { route: "/app/instructor/class", state: "error", goto: false, label: "class view, load failed" });
  });

  test("class view: empty", async ({ page }) => {
    await edit(page, "/classes/c1/students", (body) => ({ ...body, students: [] }));
    await page.goto("/app/instructor/class?class=c1&week=11");
    await expect(page.getByText("No students in this class this week.")).toBeVisible();
    await expectAccessible(page, { route: "/app/instructor/class", state: "empty", goto: false, label: "class view, no students" });
  });

  test("digest: loading", async ({ page }) => {
    const held = await hold(page, "/staff/digest");
    await page.goto("/app/instructor/digest?week=11");
    await expect(page.getByRole("heading", { level: 1, name: "Digest" })).toBeVisible();
    await expectPageLoading(page, held);
    await expectAccessible(page, { route: "/app/instructor/digest", state: "loading", goto: false, label: "digest, loading" });
    held.release();
    await expect(page.getByRole("table").first()).toBeVisible();
  });

  test("digest: error", async ({ page }) => {
    await fail(page, "/staff/digest");
    await page.goto("/app/instructor/digest?week=11");
    await expect(page.getByText("The digest could not be loaded.")).toBeVisible();
    await expectAccessible(page, { route: "/app/instructor/digest", state: "error", goto: false, label: "digest, load failed" });
  });

  test("digest: empty", async ({ page }) => {
    await edit(page, "/staff/digest", (body) => ({ ...body, groups: body.groups.map((g) => ({ ...g, rows: [], message: EMPTY_DIGEST })) }));
    await page.goto("/app/instructor/digest?week=11");
    await expect(page.getByText(EMPTY_DIGEST).first()).toBeVisible();
    await expectAccessible(page, { route: "/app/instructor/digest", state: "empty", goto: false, label: "digest, nobody to check in with" });
  });

  test("support report: loading", async ({ page }) => {
    const held = await hold(page, "/classes/c1/students/s04/support");
    await page.goto("/app/instructor/students/s04/support?class=c1&week=11");
    await expect(page.getByRole("heading", { level: 1, name: "Support report" })).toBeVisible();
    await expectPageLoading(page, held);
    await expectAccessible(page, { route: "/app/instructor/students/:studentId/support", state: "loading", goto: false, label: "support report, loading" });
    held.release();
    await expect(page.getByRole("heading", { level: 1, name: "Support report: Dara Whitfield" })).toBeVisible();
  });

  test("support report: 403 from its API", async ({ page }) => {
    await fail(page, "/classes/c1/students/s04/support", 403);
    await page.goto("/app/instructor/students/s04/support?class=c1&week=11");
    await expect(page.getByText("This page is for instructors.")).toBeVisible();
    await expectAccessible(page, { route: "/app/instructor/students/:studentId/support", state: "403", goto: false, label: "support report, 403" });
  });
});
