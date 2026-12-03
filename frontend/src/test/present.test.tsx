import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assertNoBannedWords } from "../wording/bannedWords";
import { ACCOUNTS, json, mockApi, renderApp } from "./harness";

const dist = (week: number) => ({
  classId: "c1", week, noScore: 2,
  bands: [
    { label: "90-100", lower: 90, upper: 100, count: 3 },
    { label: "80-89", lower: 80, upper: 89, count: 7 },
    { label: "0-79", lower: 0, upper: 79, count: 12 },
  ],
});

const weeks: number[] = [];
function serve() {
  weeks.length = 0;
  return mockApi(ACCOUNTS, (url) => {
    if (url.pathname.endsWith("/distribution/bands")) {
      weeks.push(Number(url.searchParams.get("week")));
      return json(dist(Number(url.searchParams.get("week"))));
    }
    return undefined;
  });
}

afterEach(() => vi.unstubAllGlobals());

const lastWeek = () => weeks[weeks.length - 1];

describe("Present mode", () => {
  it("shows only band labels, counts and the as-of week", async () => {
    serve();
    renderApp("/app/instructor/present?class=c1", { token: "i1" });
    expect(await screen.findByRole("heading", { level: 1, name: "Class bands as of week 12" })).toBeInTheDocument();
    expect(await screen.findByText("90-100")).toBeInTheDocument();
    const text = document.body.textContent ?? "";
    expect(text).toContain("80-89");
    expect(text).toContain("No score yet");
    expect(text).not.toMatch(/Demo instructor|Amara|score of|forecast|hours|support|resource|advisor|Sign out/i);
    expect(screen.getByText("PHYS 204 Mechanics")).toBeInTheDocument();
    expect(screen.getByText("7 students")).toBeInTheDocument();
    assertNoBannedWords(text);
    expect(document.querySelector("header.nav")).toBeNull();
  });

  it("left and right arrows change the week and stop at weeks 1 and 16", async () => {
    const user = userEvent.setup();
    serve();
    renderApp("/app/instructor/present?class=c1", { token: "i1" });
    await screen.findByRole("heading", { level: 1, name: "Class bands as of week 12" });
    await user.keyboard("{ArrowRight}");
    await screen.findByRole("heading", { level: 1, name: "Class bands as of week 13" });
    for (let i = 0; i < 6; i++) await user.keyboard("{ArrowRight}");
    await screen.findByRole("heading", { level: 1, name: "Class bands as of week 16" });
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("heading", { level: 1, name: "Class bands as of week 16" })).toBeInTheDocument();
    for (let i = 0; i < 20; i++) await user.keyboard("{ArrowLeft}");
    await screen.findByRole("heading", { level: 1, name: "Class bands as of week 1" });
    await waitFor(() => expect(lastWeek()).toBe(1));
    expect(Math.min(...weeks)).toBe(1);
    expect(Math.max(...weeks)).toBe(16);
  });

  it("P and Esc leave Present mode", async () => {
    const user = userEvent.setup();
    serve();
    renderApp("/app/instructor/present?class=c1", { token: "i1" });
    await screen.findByRole("heading", { level: 1, name: "Class bands as of week 12" });
    await user.keyboard("p");
    expect(await screen.findByRole("heading", { level: 1, name: "Instructor home" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/app/instructor");

    await user.click((await screen.findAllByRole("link", { name: "Present band counts" }))[0]);
    await screen.findByRole("heading", { level: 1, name: /Class bands as of week/ });
    await user.keyboard("{Escape}");
    expect(await screen.findByRole("heading", { level: 1, name: "Instructor home" })).toBeInTheDocument();
  });

  it("keys do nothing while focus is in a text field", async () => {
    const user = userEvent.setup();
    serve();
    renderApp("/app/instructor/present?class=c1", { token: "i1" });
    await screen.findByRole("heading", { level: 1, name: "Class bands as of week 12" });
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    await user.keyboard("{ArrowRight}p{Escape}");
    expect(screen.getByRole("heading", { level: 1, name: "Class bands as of week 12" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/app/instructor/present");
    input.remove();
  });

  it("redirects a student to their own home", async () => {
    serve();
    renderApp("/app/instructor/present?class=c1", { token: "s01" });
    expect(await screen.findByRole("heading", { level: 1, name: "My progress" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/app/student");
  });

  it("the instructor home links to Present mode for each class", async () => {
    serve();
    renderApp("/app/instructor", { token: "i1" });
    const links = await screen.findAllByRole("link", { name: "Present band counts" });
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/app/instructor/present?class=c1",
      "/app/instructor/present?class=c2",
    ]);
  });
});
