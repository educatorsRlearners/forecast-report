import axe from "axe-core";

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/**
 * Run axe-core over the container with the WCAG 2.0, 2.1 and 2.2 A and AA rules.
 * The colour-contrast rule is off because jsdom does no layout or CSS, so it cannot
 * compute contrast. The first screen to use each primitive gets the full browser axe
 * check instead (#136).
 */
export async function axeViolations(root: Element = document.body) {
  const results = await axe.run(root, {
    runOnly: { type: "tag", values: WCAG_TAGS },
    rules: { "color-contrast": { enabled: false } },
  });
  return results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join("; ")})`);
}
