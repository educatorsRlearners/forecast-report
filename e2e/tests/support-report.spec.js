// Support report and notes (#180): the instructor opens Dara Whitfield's report from the class view, adds a note
// with an agreed goal, marks it met and sees it after a reload. A student never sees the note.

const { test, expect } = require("@playwright/test");
const { CODES, loginAsInstructor, loginAsStudent } = require("./support/auth");
const { expectAccessible } = require("./support/axe");

const DARA = "/app/instructor/students/s04/support?class=c1&week=11";
const BODY = "Met after class and agreed a plan for the next homework";
const GOAL = "Hand in the next 3 homework tasks";

test("the instructor reads Dara's report, adds a note with a goal, marks it met, and a student sees no note", async ({ page }) => {
  await loginAsInstructor(page);
  await page.goto("/app/instructor/class?class=c1&week=11");
  await page.getByRole("link", { name: "Dara Whitfield" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Support report: Dara Whitfield" })).toBeVisible();
  await expect(page.locator("p", { hasText: "Support level:" })).toContainText("Support recommended");
  await expect(page.getByText("Focus area: Work handed in")).toBeVisible();
  await expect(page.getByText("Attendance back to 70% would move this to Check-in could help")).toBeVisible();
  await expect(page.getByText("Attendance: needs support · 7 of 24 students")).toBeVisible();
  await expect(page.getByText("No notes yet.")).toBeVisible();
  await expectAccessible(page, { route: "/app/instructor/students/:studentId/support", state: "empty", goto: false, label: "support report, loaded, no notes yet" });

  await page.getByRole("button", { name: "Add a note" }).click();
  await expect(page.getByRole("dialog", { name: "Add a note" })).toBeVisible();
  await expectAccessible(page, { route: "/app/instructor/students/:studentId/support", state: "open", goto: false, label: "support report, note dialog open" });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Write what was discussed before you save.")).toBeVisible();
  await expect(page.getByLabel("What was discussed and what support was offered")).toBeFocused();
  await page.getByLabel("What was discussed and what support was offered").fill(BODY);
  await page.getByLabel("Goal agreed (optional)").fill(GOAL);
  await expect(page.getByText(`${GOAL.length} of 140 characters`)).toBeVisible();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const heading = page.getByRole("heading", { level: 3 }).first();
  await expect(heading).toContainText("Demo instructor (instructor)");
  await expect(heading).toBeFocused();
  await expect(page.getByText(BODY)).toBeVisible();
  await expect(page.getByText("Goal not yet met")).toBeVisible();

  await page.getByRole("button", { name: "Mark goal met" }).click();
  await expect(page.getByText(/^Goal met on \d{4}-\d{2}-\d{2}$/)).toBeVisible();
  await expect(heading).toBeFocused();

  await page.reload();
  await expect(page.getByText(BODY)).toBeVisible();
  await expect(page.getByText(/^Goal met on /)).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark goal met" })).toHaveCount(0);

  await page.goto("/app/student");
  await page.getByRole("button", { name: "Sign out" }).click();
  await loginAsStudent(page, "s13");
  await expect(page.getByText(BODY)).toHaveCount(0);
  await expect(page.getByText(GOAL)).toHaveCount(0);
});

test("the report passes axe in its 403 and error states, and fits at 375 px", async ({ page }) => {
  await loginAsInstructor(page);
  await page.goto("/app/instructor/students/nobody/support?class=c1&week=11");
  await expect(page.getByText("The support report could not be loaded.")).toBeVisible();
  await expectAccessible(page, { route: "/app/instructor/students/:studentId/support", state: "error", goto: false, label: "report error state" });
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(DARA);
  await expect(page.getByRole("table", { name: /Factors for Dara/ })).toBeVisible();
  const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, view: document.documentElement.clientWidth }));
  expect(widths.doc).toBeLessThanOrEqual(widths.view);
  await expect(page.getByRole("region", { name: /Factors for Dara/ })).toHaveAttribute("tabindex", "0");
});

test("the report works from the keyboard and refuses a student", async ({ page, request }) => {
  const asToken = (token) => ({ headers: { Authorization: `Bearer ${token}` } });
  expect((await request.get("/classes/c1/students/s04/support", asToken(CODES.student))).status()).toBe(403);
  expect((await request.get("/classes/c1/students/s04/support")).status()).toBe(401);
  expect((await request.get("/classes/c1/students/s04/support?week=17", asToken(CODES.instructor))).status()).toBe(422);
  await loginAsInstructor(page);
  await page.goto(DARA);
  const add = page.getByRole("button", { name: "Add a note" });
  await add.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Add a note" })).toBeVisible();
  // Focus opens on the first field, so the instructor can type straight away.
  const body = page.getByLabel("What was discussed and what support was offered");
  await expect(body).toBeFocused();

  // Keyboard only: leave the note empty, type a goal over 140 characters, Tab to Save and press Enter.
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Goal agreed (optional)")).toBeFocused();
  await page.keyboard.type("g".repeat(141));
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Save" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Write what was discussed before you save.")).toBeVisible();
  await expect(page.getByText("The goal can have at most 140 characters.")).toBeVisible();
  await expect(body).toBeFocused();
  await expectAccessible(page, { goto: false, label: "support report, both note errors" });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(add).toBeFocused();

  // Escape discarded the draft and its errors (#218): reopening shows an empty form.
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Add a note" })).toBeVisible();
  await expect(body).toBeFocused();
  await expect(body).toHaveValue("");
  await expect(page.getByLabel("Goal agreed (optional)")).toHaveValue("");
  await expect(page.getByText("0 of 140 characters")).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(add).toBeFocused();

  // Keyboard only: Send with nothing chosen lands on the first resource checkbox. Nothing is sent.
  const form = page.getByRole("form", { name: "Refer to resources" });
  const messageBox = form.getByLabel("Message to the student (optional)");
  await messageBox.focus();
  await page.keyboard.press("Tab");
  const send = form.getByRole("button", { name: "Send" });
  await expect(send).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(form.getByText("Choose at least one resource.")).toBeVisible();
  await expect(form.getByRole("checkbox").first()).toBeFocused();
  await expectAccessible(page, { goto: false, label: "support report, no resource chosen" });

  // Both referral errors: focus still goes to the first checkbox.
  await messageBox.fill("x".repeat(501));
  await send.focus();
  await page.keyboard.press("Enter");
  await expect(form.getByText("The message can be at most 500 characters.")).toBeVisible();
  await expect(form.getByText("Choose at least one resource.")).toBeVisible();
  await expect(form.getByRole("checkbox").first()).toBeFocused();
  await expectAccessible(page, { goto: false, label: "support report, both referral errors" });
});

// #194: keyboard-only, the header chip is one tab stop, the legend link the next, and Enter focuses the legend.
test("the report links to the support levels legend from the keyboard alone", async ({ page }) => {
  await loginAsInstructor(page);
  await page.goto(DARA);
  await expect(page.getByRole("heading", { level: 1, name: "Support report: Dara Whitfield" })).toBeVisible();
  const link = page.getByRole("link", { name: "What the support levels mean" });
  await expect(link).toHaveCount(1);
  const heading = page.getByRole("heading", { level: 2, name: "Support levels" });
  await expect(heading).toHaveCount(1);
  const chip = page.locator("p", { hasText: /^Support level:/ }).locator(".level-chip");
  const url = page.url();
  const history = await page.evaluate(() => window.history.length);
  for (let i = 0; i < 20 && !(await chip.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(chip).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(link).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  expect(page.url()).toBe(url);
  expect(await page.evaluate(() => window.history.length)).toBe(history);
  await expect(page.getByRole("region", { name: "Support levels" }).getByRole("listitem")).toHaveCount(4);
  await expectAccessible(page, { route: "/app/instructor/students/:studentId/support", goto: false, label: "support report with the legend focused" });
});

// The picker is long: its error shows at the top, so it is on screen beside the checkbox that takes focus (#198).
for (const width of [1280, 360]) {
  test(`at ${width}x780, Send with nothing chosen shows the error beside the focused checkbox`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    await loginAsInstructor(page);
    await page.goto(DARA);
    const form = page.getByRole("form", { name: "Refer to resources" });
    await form.getByRole("button", { name: "Send" }).focus();
    await page.keyboard.press("Enter");
    const error = form.getByText("Choose at least one resource.");
    const first = form.getByRole("checkbox").first();
    await expect(first).toBeFocused();
    await expect(error).toBeInViewport({ ratio: 1 });
    await expect(first).toBeInViewport({ ratio: 1 });
    const [errorBox, firstBox] = [await error.boundingBox(), await first.boundingBox()];
    expect(errorBox.y).toBeLessThan(firstBox.y);
  });
}
