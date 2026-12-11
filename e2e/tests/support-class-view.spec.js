// Class view and digest (#181): the instructor sorts and filters every student, then opens the
// digest. Read-only, so the seed is left as found. Axe, keyboard and 375 px checks run here too.

const { test, expect } = require("@playwright/test");
const { CODES, loginAsInstructor, loginAsStudent } = require("./support/auth");
const { expectAccessible } = require("./support/axe");

const CLASS_C1_WEEK_11 = "/app/instructor/class?class=c1&week=11";
const asToken = (token) => ({ headers: { Authorization: `Bearer ${token}` } });

const rowHeaders = (page) => page.getByRole("table", { name: /every student/ }).locator("tbody th");

test("the instructor sorts and filters the class view, then opens the digest", async ({ page }) => {
  await loginAsInstructor(page);
  await page.getByRole("link", { name: "Class view" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Class view" })).toBeVisible();

  await page.goto(CLASS_C1_WEEK_11);
  await expect(rowHeaders(page)).toHaveCount(24);
  const dara = page.getByRole("row", { name: /Dara Whitfield/ });
  await expect(dara.getByText("Support recommended")).toBeVisible();
  await expect(dara.getByText("Work handed in")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Support levels" })).toBeVisible();
  await expectAccessible(page, { label: "class view, week 11" });

  await page.getByRole("button", { name: "Score", exact: true }).click();
  await expect(page.getByRole("columnheader", { name: "Score", exact: true })).toHaveAttribute("aria-sort", "ascending");
  await expect(rowHeaders(page).first()).toHaveText("Tessa Vermeulen");

  await page.locator("#filter-level").selectOption("Priority support");
  await expect(rowHeaders(page)).toHaveText(["Tessa Vermeulen", "Jonas Reuter", "Rosa Ibarra"]);
  await expectAccessible(page, { label: "class view filtered to Priority support" });

  await page.goto("/app/instructor/digest");
  await expect(page.getByRole("heading", { level: 1, name: "Digest" })).toBeVisible();
  await page.getByLabel("Week").selectOption("11");
  await expect(page.getByText("14 of 24 students have a focus area this week.")).toBeVisible();
  // Greta's 13 registrar credits make her week exactly 60 hours: workload needs support, so she is still above On track.
  const greta = page.getByRole("row", { name: /Greta Lindqvist/ });
  await expect(greta.getByText("Manageable workload")).toBeVisible();
  await expect(greta.getByText("Still", { exact: true })).toBeVisible();
  await expectAccessible(page, { label: "digest, week 11" });
});

test("the class view and digest pass axe", async ({ page }) => {
  await loginAsInstructor(page);
  await expectAccessible(page, { route: "/app/instructor/class" });
  await expectAccessible(page, { route: "/app/instructor/digest" });
});

test("sorting and filtering work from the keyboard alone", async ({ page }) => {
  await loginAsInstructor(page);
  await page.goto(CLASS_C1_WEEK_11);
  await expect(rowHeaders(page)).toHaveCount(24);
  const score = page.getByRole("button", { name: "Score", exact: true });
  await score.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("columnheader", { name: "Score", exact: true })).toHaveAttribute("aria-sort", "ascending");
  await page.locator("#filter-level").selectOption("On track"); // a native select, operable by keyboard
  await expect(rowHeaders(page).first()).not.toHaveText("Tessa Vermeulen");
  await page.goto("/app/instructor/digest");
  await page.getByLabel("Week").selectOption("11");
  const link = page.getByRole("link", { name: /^Students at / }).first();
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/instructor\/class\?class=c1&week=11&level=priority_support/);
  await expect(rowHeaders(page)).toHaveCount(3);
});

test("the pages fit at 375 px; the wide table scrolls inside its own region", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await loginAsInstructor(page);
  for (const route of [CLASS_C1_WEEK_11, "/app/instructor/digest?week=11"]) {
    await page.goto(route);
    await expect(page.getByRole("table").first()).toBeVisible();
    const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, view: document.documentElement.clientWidth }));
    expect(widths.doc, route).toBeLessThanOrEqual(widths.view);
    await expectAccessible(page, { label: `${route} at 375 px` });
  }
  await page.goto(CLASS_C1_WEEK_11);
  const region = page.getByRole("region", { name: /every student/ });
  await expect(region).toHaveAttribute("tabindex", "0");
});

test("a student gets 403 from both endpoints and is sent home from both screens", async ({ page, request }) => {
  expect((await request.get("/classes/c1/students?week=11", asToken(CODES.student))).status()).toBe(403);
  expect((await request.get("/staff/digest?week=11", asToken(CODES.student))).status()).toBe(403);
  expect((await request.get("/staff/digest?week=17", asToken(CODES.instructor))).status()).toBe(422);
  await loginAsStudent(page);
  for (const route of ["/app/instructor/class", "/app/instructor/digest"]) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/app\/student$/);
    await expect(page.getByRole("heading", { level: 1, name: "My progress" })).toBeVisible();
  }
});

test("a level chip explains its rule on hover; table chips are not tab stops; the report header chip is one", async ({ page }) => {
  await loginAsInstructor(page);
  await page.goto(CLASS_C1_WEEK_11);
  await expect(rowHeaders(page)).toHaveCount(24);

  // Keyboard only: no tab stop lands on a chip in the table.
  const chips = page.getByRole("table", { name: /every student/ }).locator(".level-chip.level-priority_support, .level-chip.level-on_track");
  expect(await chips.evaluateAll((els) => els.filter((e) => e.tabIndex >= 0).length)).toBe(0);

  const dara = page.getByRole("row", { name: /Dara Whitfield/ });
  const chip = dara.locator(".level-support_recommended");
  await chip.hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toHaveText("Two factors need support.");
  await expect(chip).toHaveAttribute("aria-describedby", /.+/);
  await expectAccessible(page, { goto: false, label: "class view with a level tooltip open" });

  // The tooltip stays open while the pointer is on it.
  await tip.hover();
  await page.waitForTimeout(400);
  await expect(tip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tip).toHaveCount(0);

  // Last row: the tooltip stays inside the viewport.
  const last = rowHeaders(page).last();
  await last.scrollIntoViewIfNeeded();
  await page.getByRole("table", { name: /every student/ }).locator("tbody tr").last().locator(".level-chip").first().hover();
  const box = await tip.boundingBox();
  const view = page.viewportSize();
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);

  // Report header: one tab stop that opens the tooltip on focus.
  await page.goto("/app/instructor/students/s04/support?class=c1&week=11");
  const header = page.locator("p", { hasText: "Support level:" }).locator(".level-chip");
  await expect(header).toBeVisible();
  await header.focus();
  await expect(page.getByRole("tooltip")).toHaveText("Two factors need support.");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await expect(header).toBeFocused();
});

test("the level tooltip never covers a chip in an adjacent row, and stays 8 px inside a 360 px screen", async ({ page }) => {
  await loginAsInstructor(page);
  await page.goto(CLASS_C1_WEEK_11);
  await expect(rowHeaders(page)).toHaveCount(24);
  const rows = page.getByRole("table", { name: /every student/ }).locator("tbody tr");
  const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  for (const index of [0, 5, 23]) {
    const row = rows.nth(index);
    await row.scrollIntoViewIfNeeded();
    await row.locator(".level-chip").first().hover();
    const tip = page.getByRole("tooltip");
    await expect(tip).toBeVisible();
    const tipBox = await tip.boundingBox();
    // Every chip in the table (Support level and Weekly hours), except the one hovered, must stay uncovered.
    const boxes = await page.getByRole("table", { name: /every student/ }).evaluate((table, i) => {
      const hovered = table.querySelectorAll("tbody tr")[i].querySelector(".level-chip");
      return [...table.querySelectorAll(".level-chip")].filter((c) => c !== hovered).map((c) => {
        const r = c.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      });
    }, index);
    expect(boxes.length).toBeGreaterThan(40);
    for (const chip of boxes) expect(overlaps(tipBox, chip), `row ${index}: tooltip overlaps a chip`).toBe(false);
    const rowBox = await row.boundingBox();
    expect(overlaps(tipBox, rowBox), `row ${index}: tooltip covers its own row`).toBe(false);
    await page.mouse.move(0, 0);
    await expect(tip).toHaveCount(0);
  }
  await page.setViewportSize({ width: 360, height: 640 });
  await page.reload();
  await expect(rowHeaders(page)).toHaveCount(24);
  await rows.nth(2).locator(".level-chip").first().hover();
  const box = await page.getByRole("tooltip").boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(8);
  expect(box.x + box.width).toBeLessThanOrEqual(360 - 8);
});

test("the level tooltip covers no chip on the digest or the report history table", async ({ page }) => {
  await loginAsInstructor(page);
  const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  for (const route of ["/app/instructor/digest?week=11", "/app/instructor/students/s04/support?class=c1&week=11"]) {
    await page.goto(route);
    const rows = page.locator(route.includes("/support") ? "section[aria-labelledby=history-heading] tbody tr" : "table tbody tr:has(.level-chip)");
    await expect(rows.first()).toBeVisible();
    const count = await rows.count();
    for (const index of new Set([0, Math.floor(count / 2), count - 1])) {
      const row = rows.nth(index);
      await row.scrollIntoViewIfNeeded();
      const chip = row.locator(".level-chip").first();
      await chip.hover();
      const tip = page.getByRole("tooltip");
      await expect(tip, `${route} row ${index} of ${count}`).toBeVisible();
      const tipBox = await tip.boundingBox();
      const boxes = await page.locator("main .level-chip").evaluateAll((els) =>
        els.filter((e) => e.getAttribute("aria-describedby") === null).map((e) => {
          const r = e.getBoundingClientRect();
          return { x: r.x, y: r.y, width: r.width, height: r.height };
        }));
      for (const other of boxes) expect(overlaps(tipBox, other), `${route} row ${index}: tooltip overlaps a chip`).toBe(false);
      await page.mouse.move(0, 0);
      await expect(tip).toHaveCount(0);
    }
  }
});

// #194: keyboard-only, the Digest's legend link moves focus to the support levels legend on the same page.
test("the digest links to the support levels legend from the keyboard alone", async ({ page }) => {
  await loginAsInstructor(page);
  await page.goto("/app/instructor/digest?week=11");
  await expect(page.getByText("14 of 24 students have a focus area this week.")).toBeVisible();
  const link = page.getByRole("link", { name: "What the support levels mean" });
  await expect(link).toHaveCount(1);
  const heading = page.getByRole("heading", { level: 2, name: "Support levels" });
  await expect(heading).toHaveCount(1);
  const url = page.url();
  const history = await page.evaluate(() => window.history.length);
  for (let i = 0; i < 20 && !(await link.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(link).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  expect(page.url()).toBe(url);
  expect(await page.evaluate(() => window.history.length)).toBe(history);
  await expect(page.getByRole("region", { name: "Support levels" }).getByRole("listitem")).toHaveCount(4);
  await expectAccessible(page, { goto: false, label: "digest with the legend focused" });
});

// #195: a Weekly hours chip explains its band on hover; the Weekly hours legend is the keyboard route.
// Copied from WORKLOAD_LEGEND in frontend/src/components/LevelChip.tsx, so a changed sentence fails here too.
const WORKLOAD_LEGEND = [
  { label: "On track", code: "+", text: "Under 50 hours in the week." },
  { label: "Could help", code: "avg", text: "50 hours or more in the week, but under 60." },
  { label: "Needs support", code: "-", text: "60 hours or more in the week." },
  { label: "Not reported", code: "n/a", text: "No approved baseline this week, so no hours to count." },
];
const sentenceOf = (chipText) => WORKLOAD_LEGEND.find(({ label }) => chipText.includes(label)).text;
const boxOverlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
// Every chip on the page except the open tooltip's trigger.
const otherChipBoxes = (page) =>
  page.locator(".level-chip").evaluateAll((els) =>
    els.filter((e) => e.getAttribute("aria-describedby") === null).map((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }));

test("a Weekly hours chip explains its band on hover, covers no other chip, and passes axe", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await loginAsInstructor(page);
  await page.goto(CLASS_C1_WEEK_11);
  await expect(rowHeaders(page)).toHaveCount(24);
  const table = page.getByRole("table", { name: /every student/ });
  const rows = table.locator("tbody tr");
  const tip = page.getByRole("tooltip");
  // Find the Weekly hours column by its header; the Student row header is cell 0, so the column index is its td position.
  const column = (await table.getByRole("columnheader").allTextContents()).findIndex((t) => t.startsWith("Weekly hours"));
  expect(column).toBeGreaterThan(0);
  const workloadChip = (row) => row.locator(`td:nth-of-type(${column}) .level-chip`);

  // No workload chip in the table is a tab stop or a note.
  const all = workloadChip(rows);
  await expect(all).toHaveCount(24);
  expect(await all.evaluateAll((els) => els.filter((e) => e.tabIndex >= 0 || e.hasAttribute("role")).length)).toBe(0);

  // Every band shown this week gives its own sentence.
  const texts = await all.allTextContents();
  const shown = WORKLOAD_LEGEND.filter(({ label }) => texts.some((t) => t.includes(label)));
  expect(shown.length).toBeGreaterThan(1);
  for (const { label, text } of shown) {
    const chip = all.filter({ hasText: label }).first();
    await chip.scrollIntoViewIfNeeded();
    await chip.hover();
    await expect(tip).toHaveText(text);
    await expect(chip).toHaveAttribute("aria-describedby", /.+/);
    await page.mouse.move(0, 0);
    await expect(tip).toHaveCount(0);
  }

  // First, middle and last rows, and a Not reported chip (the longest sentence): at most 220 px wide (or the
  // viewport less 16 px, if narrower), at least 130 px (the workload tooltip's minWidth), and 8 px inside the viewport
  // on every edge. From 1024 px up every other chip on the page, level or workload, also stays uncovered (#195, #209).
  const notReported = texts.findIndex((t) => t.includes("Not reported"));
  expect(notReported).toBeGreaterThanOrEqual(0);
  const sampled = [...new Set([0, 12, 23, notReported])];
  const expectPlaced = async (index, { width, height, chipsClear }, onOpen) => {
    const where = `${width} x ${height}, row ${index}`;
    const row = rows.nth(index);
    await row.scrollIntoViewIfNeeded();
    const chip = workloadChip(row);
    await chip.hover();
    await expect(tip).toHaveText(sentenceOf(await chip.textContent()));
    const tipBox = await tip.boundingBox();
    expect(tipBox.width, `${where}: tooltip width`).toBeLessThanOrEqual(Math.min(220, width - 16));
    expect(tipBox.width, `${where}: tooltip width`).toBeGreaterThanOrEqual(130);
    expect(tipBox.x, `${where}: left edge`).toBeGreaterThanOrEqual(8);
    expect(tipBox.y, `${where}: top edge`).toBeGreaterThanOrEqual(8);
    expect(tipBox.x + tipBox.width, `${where}: right edge`).toBeLessThanOrEqual(width - 8);
    expect(tipBox.y + tipBox.height, `${where}: bottom edge`).toBeLessThanOrEqual(height - 8);
    if (chipsClear) {
      const boxes = await otherChipBoxes(page);
      expect(boxes.length).toBeGreaterThan(40);
      for (const other of boxes) expect(boxOverlaps(tipBox, other), `${where}: workload tooltip overlaps a chip`).toBe(false);
    }
    await onOpen?.(tipBox);
    await page.mouse.move(0, 0);
    await expect(tip).toHaveCount(0);
  };
  for (const index of sampled) {
    await expectPlaced(index, { width: 1280, height: 720, chipsClear: true }, async (tipBox) => {
      // At 1280 px the tooltip does not shrink without need. Since #245 the longer movement copy ("same score
      // range") widens the columns, so the support-level chips end about 35 px further right and the left-hand
      // placement needs one 20 px step (SHRINK_STEP) to clear them: 200 px, not the full 220 px.
      if (index === notReported) expect(tipBox.width, "1280 px, Not reported: one step narrower").toBeCloseTo(200, 0);
      if (index === 12) await expectAccessible(page, { goto: false, label: "class view with a workload tooltip open" });
    });
  }

  // The same rows at other widths (the table is still in its default sort, so they are the same students). At
  // 1100 x 800 the Focus area column is narrower than 220 px, and at 1024 x 768 it is about 133 px, so the tooltip
  // shrinks (down to 130 px) to fit beside the cell, covering no chip (#209). Below 1024 px it only has to keep its
  // width cap and stay inside the screen: at 360 x 640 any 220 px box spans the Weekly hours chips' x range, so
  // there it may fall back below the chip and cover the next row's.
  for (const [viewport, chipsClear] of [
    [{ width: 1100, height: 800 }, true],
    [{ width: 1024, height: 768 }, true],
    [{ width: 360, height: 640 }, false],
  ]) {
    await page.setViewportSize(viewport);
    for (const index of sampled) await expectPlaced(index, { ...viewport, chipsClear });
  }

  // At 1024 x 768 the same rows' level tooltips (320 px, no minWidth) also cover no other chip (#209).
  await page.setViewportSize({ width: 1024, height: 768 });
  for (const index of sampled) {
    const where = `1024 x 768, row ${index}`;
    const row = rows.nth(index);
    await row.scrollIntoViewIfNeeded();
    await row.locator(".level-chip").first().hover();
    await expect(tip).toBeVisible();
    const tipBox = await tip.boundingBox();
    expect(tipBox.width, `${where}: level tooltip width`).toBeLessThanOrEqual(320);
    const boxes = await otherChipBoxes(page);
    expect(boxes.length).toBeGreaterThan(40);
    for (const other of boxes) expect(boxOverlaps(tipBox, other), `${where}: level tooltip overlaps a chip`).toBe(false);
    await page.mouse.move(0, 0);
    await expect(tip).toHaveCount(0);
  }

  // Sorting closes an open workload tooltip.
  await workloadChip(rows.first()).hover();
  await expect(tip).toBeVisible();
  await page.getByRole("button", { name: "Weekly hours" }).click();
  await expect(tip).toHaveCount(0);
});

test("the Weekly hours legend follows the Support levels legend on the class view only, and passes axe", async ({ page }) => {
  await loginAsInstructor(page);
  await page.goto(CLASS_C1_WEEK_11);
  await expect(rowHeaders(page)).toHaveCount(24);
  const heading = page.getByRole("heading", { level: 2, name: "Weekly hours" });
  await expect(heading).toHaveCount(1);
  await expect(heading).not.toHaveAttribute("tabindex");
  const legend = page.getByRole("region", { name: "Weekly hours" });
  await expect(legend.getByRole("listitem")).toHaveText(
    WORKLOAD_LEGEND.map(({ label, code, text }) => `${label} (${code}) ${text}`),
  );
  expect((await page.locator("main h1, main h2").allTextContents()).slice(-2)).toEqual(["Support levels", "Weekly hours"]);
  await heading.scrollIntoViewIfNeeded();
  await expectAccessible(page, { goto: false, label: "class view with the Weekly hours legend in view" });
  for (const route of ["/app/instructor/digest?week=11", "/app/instructor/students/s04/support?class=c1&week=11"]) {
    await page.goto(route);
    await expect(page.getByRole("heading", { level: 2, name: "Support levels" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Weekly hours" })).toHaveCount(0);
  }
});

test("keyboard only, Tab through the class view never lands on a chip or the Weekly hours heading", async ({ page }) => {
  await loginAsInstructor(page);
  await page.goto(CLASS_C1_WEEK_11);
  await expect(rowHeaders(page)).toHaveCount(24);
  let inMainStops = 0;
  for (let i = 0; i < 200; i++) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(() => {
      const el = document.activeElement;
      return {
        inMain: document.getElementById("main")?.contains(el) ?? false,
        chip: !!el?.closest(".level-chip"),
        heading: /^H[1-6]$/.test(el?.tagName ?? "") ? el.textContent : null,
        text: `${el?.tagName} ${el?.textContent?.slice(0, 40)}`,
      };
    });
    expect(stop.chip, `tab stop ${i} is a chip: ${stop.text}`).toBe(false);
    expect(stop.heading, `tab stop ${i} is a heading`).toBeNull();
    if (inMainStops > 0 && !stop.inMain) break;
    if (stop.inMain) inMainStops++;
  }
  // The pass went through the filters, the sort buttons and the 24 student links, then left the page content.
  expect(inMainStops).toBeGreaterThan(24);
});
