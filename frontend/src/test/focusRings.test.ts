import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(process.cwd(), "src/app.css"), "utf8");

// A focus rule written as a descendant (`.x :focus-visible`) never matches `.x` itself. Any element that
// takes focus on its own needs its own `:focus-visible` rule, with the same ring.
describe("focus ring rules", () => {
  it("rings the dialog container itself, inside the dialog so it never lands on the backdrop", () => {
    const rule = css.match(/^\.dialog:focus-visible\s*\{([^}]*)\}/m);
    expect(rule, ".dialog:focus-visible rule").not.toBeNull();
    expect(rule![1]).toContain("outline: 2px solid var(--color-accent-700)");
    expect(rule![1]).toContain("outline-offset: calc(var(--space-1) * -1)");
  });

  it("every element that takes focus itself has its own focus-visible rule", () => {
    for (const selector of [".tab", ".tab-panel", ".menu-item", ".table-scroll", ".dialog"]) {
      expect(css).toMatch(new RegExp(`${selector.replace(".", "\\.")}:focus-visible`));
    }
  });
});
