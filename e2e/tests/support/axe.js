// Reusable accessibility check for every screen (WCAG 2.0, 2.1 and 2.2, levels A and AA).
//
//   await expectAccessible(page);                       // the page as it is now
//   await expectAccessible(page, { route: "/app/x" });  // go to a route first
//
// Fails on any violation and lists the rule id and each offending element.

const AxeBuilder = require("@axe-core/playwright").default;
const { expect } = require("@playwright/test");

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

function describeViolations(violations) {
  return violations
    .map((v) => {
      const nodes = v.nodes.map((n) => `    ${n.target.join(" ")}\n      ${n.html}`).join("\n");
      return `${v.id} (${v.impact}): ${v.help}\n${nodes}`;
    })
    .join("\n\n");
}

// A route with a parameter (":studentId") cannot be opened as written: pass the address to open as `goto`,
// or `goto: false` to check the page as it is now (after clicks, or with a dialog open).
async function expectAccessible(page, { route, label, goto = route } = {}) {
  if (goto) await page.goto(goto);
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const where = label ?? route ?? page.url();
  expect(
    results.violations,
    `${results.violations.length} accessibility violation(s) on ${where}:\n${describeViolations(results.violations)}`,
  ).toEqual([]);
}

module.exports = { expectAccessible, WCAG_TAGS };
