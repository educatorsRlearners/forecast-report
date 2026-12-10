// The MVP walkthrough (#179): one student, one instructor, the whole story in order.
// A student sends a baseline; the instructor approves it with a message; the student sees it; the instructor
// opens the class view, the digest and that student's support report, adds a note with an agreed goal and
// refers the student to a resource; the student sees the referral and her own suggestions (with no factor
// names), My progress and My week; the instructor switches My focus on and the student sees it.
//
// It uses Tessa Vermeulen (s20), whom no other spec touches, and starts by switching My focus off, so it can
// run twice in a row and after the other specs. Each run adds one baseline, one note and one referral.

const { test, expect } = require("@playwright/test");
const { CODES, loginAsInstructor, loginAsStudent } = require("./support/auth");
const { expectAccessible, expectHeadingOrder } = require("./support/axe");

test.describe.configure({ mode: "serial" });

const STUDENT = "s20";
const NAME = "Tessa Vermeulen";
const APPROVAL_MESSAGE = "Welcome aboard. Your plan looks workable.";
const NOTE = "Talked through the homework plan after class and offered tutoring";
const GOAL = "Hand in the next 3 homework tasks";
const REFERRAL_MESSAGE = "The tutoring centre can help with problem sets";
const TUTORING = "Free tutoring centre";
const OFF_SENTENCE = "Your instructor will share this after you've had a chance to talk.";
const SUPPORT_ROUTE = "/app/instructor/students/:studentId/support";
const FACTOR_WORDS = /steady progress|work handed in|attendance|participation|on track to pass|records complete|manageable workload|priority support|support recommended|check-in could help/i;

const asToken = (token) => ({ headers: { Authorization: `Bearer ${token}` } });
const noOverflow = async (page, where) => {
  const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, view: document.documentElement.clientWidth }));
  expect(widths.doc, where).toBeLessThanOrEqual(widths.view);
};

let supportUrl;

test("the student sends a baseline and the instructor approves it with a message", async ({ page, browser, request }) => {
  // Start from a known state: My focus is off for the class.
  expect((await request.patch("/classes/c1/settings", { ...asToken(CODES.instructor), data: { show_focus: false } })).status()).toBe(200);

  await loginAsStudent(page, STUDENT);
  await page.goto("/app/student/commitments");
  await page.getByLabel("Study for this class, hours a week").fill("6");
  await page.getByLabel("Study for other classes, hours a week").fill("28"); // Tessa's schedule: 14 other credits
  await page.getByLabel("Work, hours a week").fill("5");
  await page.getByRole("button", { name: "Send for approval" }).click();
  await expect(page.getByText("Pending approval")).toBeVisible();

  const instructor = await browser.newPage();
  await loginAsInstructor(instructor);
  await instructor.goto("/app/instructor/approvals");
  const card = instructor.getByRole("article").filter({ hasText: "Tessa" });
  await card.getByLabel(/Message to the student/).fill(APPROVAL_MESSAGE);
  await card.getByLabel(/Counts from week/).fill("1");
  await card.getByRole("button", { name: /^Approve/ }).click();
  await expect(card).toHaveCount(0);
  await instructor.close();

  await page.goto("/app/student/commitments");
  await expect(page.getByText("Approved from week 1")).toBeVisible();
  await expect(page.getByText(APPROVAL_MESSAGE)).toBeVisible();
});

test("the instructor opens the class view, the digest and the support report, adds a note and refers the student", async ({ page }) => {
  await loginAsInstructor(page);
  await page.goto("/app/instructor/class?class=c1&week=11");
  await expect(page.getByRole("row", { name: new RegExp(NAME) })).toBeVisible();

  await page.goto("/app/instructor/digest?week=11");
  await expect(page.getByRole("row", { name: new RegExp(NAME) })).toBeVisible();

  await page.goto("/app/instructor/class?class=c1&week=11");
  await page.getByRole("link", { name: NAME, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Support report: ${NAME}` })).toBeVisible();
  supportUrl = page.url();
  await expect(page.getByText("My focus is off.")).toBeVisible();
  await expect(page.getByText("This applies to every student in this class.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Referrals" })).toBeVisible();

  // The note, with an agreed goal.
  await page.getByRole("button", { name: "Add a note" }).click();
  await page.getByLabel("What was discussed and what support was offered").fill(NOTE);
  await page.getByLabel("Goal agreed (optional)").fill(GOAL);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(NOTE).first()).toBeVisible();

  // The referral: pick a resource, write a message, send, and see it listed.
  const form = page.getByRole("form", { name: "Refer to resources" });
  await form.getByRole("button", { name: "Send" }).click();
  await expect(form.getByText("Choose at least one resource.")).toBeVisible();
  await form.getByRole("checkbox", { name: TUTORING }).check();
  await form.getByLabel("Message to the student (optional)").fill(REFERRAL_MESSAGE);
  await expect(form.getByText(`${REFERRAL_MESSAGE.length} of 500 characters`)).toBeVisible();
  await form.getByRole("button", { name: "Send" }).click();
  const sent = form.getByText("Referral sent: 1 resource.");
  await expect(sent).toBeVisible();
  await expect(sent).toBeFocused();
  const list = page.getByRole("list", { name: "Referrals so far" });
  await expect(list.getByText(TUTORING).first()).toBeVisible();
  await expect(list.getByText(`Message: ${REFERRAL_MESSAGE}`).first()).toBeVisible();
  await expect(page.getByText("No referrals yet")).toHaveCount(0);
  await expectAccessible(page, { route: SUPPORT_ROUTE, goto: false, label: "support report with the referral form" });
  // Each referral card is an h3 under the h2 "Referrals", so the outline skips no level.
  await expect(list.getByRole("heading", { level: 3, name: TUTORING }).first()).toBeVisible();
  await expectHeadingOrder(page, "support report with a referral");

  // It survives a reload.
  await page.reload();
  await expect(page.getByRole("list", { name: "Referrals so far" }).getByText(TUTORING).first()).toBeVisible();
});

test("the student sees the referral, her suggestions with no factor names, My progress and My week", async ({ page }) => {
  await loginAsStudent(page, STUDENT);
  await page.goto("/app/student");
  await page.getByRole("link", { name: "Resources" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Resources" })).toBeVisible();
  await expectAccessible(page, { route: "/app/student/resources", label: "student resources" });

  const headings = await page.getByRole("heading", { level: 2 }).allTextContents();
  expect(headings).toEqual(["Suggested by your instructor", "Suggested for you", "Resource directory"]);
  const byInstructor = page.getByRole("region", { name: "Suggested by your instructor" });
  await expect(byInstructor.getByText(TUTORING)).toHaveCount(1);
  await expect(byInstructor.getByText(`Message from your instructor: ${REFERRAL_MESSAGE}`)).toHaveCount(1);
  // Only the instructor's suggestions are open; the other two sections wait behind a toggle.
  const forYou = page.getByRole("region", { name: "Suggested for you" });
  await expect(forYou.getByRole("heading", { level: 3 }).first()).toBeHidden();
  await forYou.getByText("Suggested for you").click();
  await page.getByRole("region", { name: "Resource directory" }).getByText("Resource directory").click();
  await expect(forYou.getByRole("heading", { level: 3 }).first()).toBeVisible();
  await expect(forYou.getByText(TUTORING)).toHaveCount(0); // already suggested by the instructor
  // Instructor suggestions are h3 under their h2; the other cards are h4 under a category h3.
  await expect(byInstructor.getByRole("heading", { level: 3, name: TUTORING })).toBeVisible();
  await expect(forYou.getByRole("heading", { level: 4 }).first()).toBeVisible();
  await expectHeadingOrder(page, "student resources with an instructor suggestion");
  expect(await page.locator("main").innerText()).not.toMatch(FACTOR_WORDS);

  // The directory search.
  await page.getByLabel("Search resources").fill("tutoring");
  await expect(page.getByText("No resources match your search.")).toHaveCount(0);
  await page.getByLabel("Search resources").fill("zzzz");
  await expect(page.getByText("No resources match your search.")).toBeVisible();

  await page.goto("/app/student");
  await expect(page.getByRole("heading", { level: 1, name: "My progress" })).toBeVisible();
  await page.goto("/app/student/week");
  await expect(page.getByRole("heading", { level: 1, name: "My week" })).toBeVisible();
});

test("My focus is off until the instructor switches it on, then the student sees it", async ({ page, browser }) => {
  await loginAsStudent(page, STUDENT);
  await page.goto("/app/student/focus");
  await expect(page.getByRole("heading", { level: 1, name: "My focus" })).toBeVisible();
  await expect(page.getByText(OFF_SENTENCE)).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 })).toHaveCount(0);
  await expectAccessible(page, { route: "/app/student/focus", label: "my focus, switched off" });

  const instructor = await browser.newPage();
  try {
    await loginAsInstructor(instructor);
    await instructor.goto(supportUrl);
    const toggle = instructor.getByRole("checkbox", { name: "Show My focus to students" });
    await toggle.click(); // the box changes once the server has saved
    await expect(toggle).toBeChecked();
    await expect(instructor.getByText("My focus is on.")).toBeVisible();

    await page.goto("/app/student/focus");
    await expect(page.getByRole("heading", { level: 2, name: "Your strengths" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Your focus" })).toBeVisible();
    await expect(page.getByText(OFF_SENTENCE)).toHaveCount(0);
    await expect(page.getByText(/^Goal: /)).toBeVisible();
    expect(await page.locator("main").innerText()).not.toMatch(/priority support|support recommended|check-in|note|referral|class/i);
    await expectAccessible(page, { label: "my focus, switched on" });
  } finally {
    await instructor.request.patch("/classes/c1/settings", { ...asToken(CODES.instructor), data: { show_focus: false } });
    await instructor.close();
  }
});

test("the new screens fit at 375 px and the referral form works from the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await loginAsStudent(page, STUDENT);
  for (const route of ["/app/student/resources", "/app/student/focus"]) {
    await page.goto(route);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await noOverflow(page, route);
    await expectAccessible(page, { goto: false, label: `${route} at 375 px` });
  }
  await page.getByRole("button", { name: "Sign out" }).click();

  await loginAsInstructor(page);
  await page.goto(supportUrl);
  const form = page.getByRole("form", { name: "Refer to resources" });
  await expect(form).toBeVisible();
  await noOverflow(page, "support report with the referral form");

  // Keyboard only: reach a checkbox, tick it, move to the message, then to Send.
  const library = form.getByRole("checkbox", { name: "Library and research help" });
  await library.focus();
  await page.keyboard.press("Space");
  await expect(library).toBeChecked();
  await page.keyboard.press("Tab");
  const next = await page.evaluate(() => document.activeElement?.getAttribute("type") ?? document.activeElement?.tagName);
  expect(["checkbox", "TEXTAREA"]).toContain(next);
  await form.getByLabel("Message to the student (optional)").focus();
  await page.keyboard.type("Quiet study space");
  await page.keyboard.press("Tab");
  await expect(form.getByRole("button", { name: "Send" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(form.getByText("Referral sent: 1 resource.")).toBeFocused();
});

test("a student cannot use the instructor referral and switch endpoints", async ({ request }) => {
  const student = asToken(STUDENT);
  expect((await request.post(`/classes/c1/students/${STUDENT}/referrals`, { ...student, data: { resource_ids: ["c1-r-tutoring"] } })).status()).toBe(403);
  expect((await request.get(`/classes/c1/students/${STUDENT}/referrals`, student)).status()).toBe(403);
  expect((await request.patch("/classes/c1/settings", { ...student, data: { show_focus: true } })).status()).toBe(403);
  expect((await request.get("/me/resources", asToken(CODES.instructor))).status()).toBe(403);
  expect((await request.get("/me/focus", asToken(CODES.instructor))).status()).toBe(403);
  // Another student never sees Tessa's referral or message.
  const other = await (await request.get("/me/resources", asToken("s13"))).text();
  expect(other).not.toContain(REFERRAL_MESSAGE);
});
