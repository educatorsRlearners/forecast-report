import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BANNED_WORDS, assertNoBannedWords, findBannedWords } from "../wording/bannedWords";
import { mockApi, renderApp } from "./harness";

describe("banned wording helper", () => {
  it.each(BANNED_WORDS)("catches %s", (word) => {
    expect(() => assertNoBannedWords(`You are ${word} today`)).toThrow(/Banned wording/);
    expect(() => assertNoBannedWords(word.toUpperCase())).toThrow();
    expect(findBannedWords(`Hello. ${word}!`)).toContain(word);
  });

  it("matches on word boundaries, not substrings", () => {
    expect(findBannedWords("brisk walk, a pour of tea, weakness is not matched, belated")).toEqual([]);
    expect(() => assertNoBannedWords("Nothing to see")).not.toThrow();
  });
});

describe("shell wording", () => {
  beforeEach(() => {
    mockApi();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function visibleText(): string {
    const labels = Array.from(document.body.querySelectorAll("[aria-label],[title]")).map(
      (el) => `${el.getAttribute("aria-label") ?? ""} ${el.getAttribute("title") ?? ""}`,
    );
    return `${document.body.textContent ?? ""} ${labels.join(" ")} ${document.title}`;
  }

  it("sign-in screen", () => {
    renderApp();
    assertNoBannedWords(visibleText());
  });

  it("sign-in error states", async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByText(/Enter your access code/);
    assertNoBannedWords(visibleText());
    await user.type(screen.getByLabelText("Access code"), "nonsense{Enter}");
    await screen.findByText(/not recognised/);
    assertNoBannedWords(visibleText());
  });

  it.each([
    ["s01", "/app/student", "My progress"],
    ["i1", "/app/instructor", "Instructor home"],
    ["i1", "/app/instructor/class", "Class view"],
    ["i1", "/app/instructor/digest", "Digest"],
    ["adv1", "/app/advisor", "Advisor home"],
    ["s01", "/app/student/resources", "Resources"],
    ["s01", "/app/student/focus", "My focus"],
    ["i1", "/app/instructor/students/s04/support?class=c1&week=11", "Support report"],
    ["s01", "/app/instructor", "You do not have access to this page"],
    ["s01", "/app/nowhere", "Page not found"],
  ])("%s at %s", async (token, path, heading) => {
    renderApp(path, { token });
    await screen.findByRole("heading", { level: 1, name: heading });
    assertNoBannedWords(visibleText());
  });
});
