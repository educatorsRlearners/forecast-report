import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assertNoBannedWords } from "../wording/bannedWords";
import { ACCOUNTS, json, mockApi, renderApp } from "./harness";

const CAPTION =
  "A projection from your scores so far this term, assuming things carry on as they are. It is not a prediction about you, and it changes as you go.";
const AVAILABLE = { state: "available", label: "80-100 likely", message: null, caption: CAPTION };
const UNAVAILABLE = { state: "unavailable", label: null, message: "Forecast available after 2 more weeks of scores", caption: null };
const FINAL = { state: "final", label: "Final score range: 80-89", message: null, caption: null };

const part = (key: string, label: string, over: object = {}) => ({
  key, label, earned: 4, possible: 5, weight: 25, effectiveWeight: 25, points: 20, missing: false, ...over,
});

function progress(week: number, over: object = {}) {
  return {
    classId: "c1", studentId: "s01", week, score: 84.8,
    scoreRange: { label: "80-89", lower: 80, upper: 89 },
    gap: { points: 5.2, nextScoreRange: "90-100" },
    movement: "up one score range",
    forecast: AVAILABLE,
    breakdown: {
      week: {
        score: 84.8, scoreRange: { label: "80-89", lower: 80, upper: 89 },
        parts: [
          part("homework", "Homework", { weight: 50, effectiveWeight: 62.5, points: 50 }),
          part("project", "Project scores", { earned: null, possible: null, weight: 30, effectiveWeight: 0, points: 0, missing: true }),
          part("quizzes", "Quizzes", { weight: 20, effectiveWeight: 37.5, points: 34.8 }),
        ],
      },
      termToDate: {
        score: 84.8, scoreRange: { label: "80-89", lower: 80, upper: 89 },
        parts: [part("homework", "Homework", { points: 84.8, effectiveWeight: 100 })],
      },
    },
    ...over,
  };
}

const distribution = (week: number, over: object = {}) => ({
  classId: "c1", week, noScore: 1,
  scoreRanges: [
    { label: "90-100", lower: 90, upper: 100, count: 3 },
    { label: "80-89", lower: 80, upper: 89, count: 6 },
    { label: "0-79", lower: 0, upper: 79, count: 1 },
  ],
  yourScoreRange: "80-89", ...over,
});

const requested: string[] = [];
function serve(handlers: { progress?: (week: number) => Response; distribution?: (week: number) => Response } = {}) {
  requested.length = 0;
  return mockApi(ACCOUNTS, (url) => {
    requested.push(url.pathname + url.search);
    const week = Number(url.searchParams.get("week"));
    if (url.pathname.endsWith("/progress")) return (handlers.progress ?? ((w) => json(progress(w))))(week);
    if (url.pathname.endsWith("/distribution/score-ranges")) return (handlers.distribution ?? ((w) => json(distribution(w))))(week);
    return undefined;
  });
}

afterEach(() => vi.unstubAllGlobals());

function pageText() {
  return document.body.textContent ?? "";
}

describe("My progress", () => {
  it("shows the score range, gap, movement and as-of week for the default week", async () => {
    serve();
    renderApp("/app/student", { token: "s01" });
    expect(await screen.findByRole("heading", { level: 1, name: "My progress" })).toBeInTheDocument();
    expect(await screen.findByText("80-89", { selector: ".big-score-range" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Your score range as of week 12" })).toBeInTheDocument();
    expect(screen.getByText("5.2 points to 90-100")).toBeInTheDocument();
    expect(screen.getByText("Movement since last week: up one score range")).toBeInTheDocument();
    expect(screen.getByLabelText("Week")).toHaveValue("12"); // latestCompleteWeekId is w12
    assertNoBannedWords(pageText());
    expect(pageText()).not.toMatch(/\b[A-F][+-]?\s+(grade|band)\b/);
    expect(pageText()).not.toMatch(/\bbands?\b/i); // #245: the grade-style word is "score range"
  });

  it("offers weeks 1 to 16 and a change of week updates every part", async () => {
    const user = userEvent.setup();
    serve({
      progress: (w) =>
        json(w === 3 ? progress(3, { scoreRange: { label: "70-79", lower: 70, upper: 79 }, gap: { points: 1.5, nextScoreRange: "80-89" }, movement: "same score range" }) : progress(w)),
      distribution: (w) => json(distribution(w, w === 3 ? { yourScoreRange: "0-79" } : {})),
    });
    renderApp("/app/student", { token: "s01" });
    await screen.findByText("80-89", { selector: ".big-score-range" });
    const select = screen.getByLabelText("Week");
    expect(within(select).getAllByRole("option")).toHaveLength(16);
    await user.selectOptions(select, "3");
    expect(await screen.findByText("70-79", { selector: ".big-score-range" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Your score range as of week 3" })).toBeInTheDocument();
    expect(screen.getByText("1.5 points to 80-89")).toBeInTheDocument();
    expect(screen.getByText("Movement since last week: same score range")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Your class as of week 3" })).toBeInTheDocument();
    expect(requested.some((r) => r.includes("/progress?week=3"))).toBe(true);
    expect(requested.some((r) => r.includes("/distribution/score-ranges?week=3"))).toBe(true);
  });

  it("shows nothing for movement when there is none, and nothing for gap in the top score range", async () => {
    serve({ progress: (w) => json(progress(w, { movement: null, gap: null })) });
    renderApp("/app/student", { token: "s01" });
    await screen.findByText("80-89", { selector: ".big-score-range" });
    expect(pageText()).not.toMatch(/Movement/);
    expect(pageText()).not.toMatch(/points to/);
  });

  it("opens the breakdown with one click, marks missing criteria in text, and the rows add up", async () => {
    const user = userEvent.setup();
    serve();
    renderApp("/app/student", { token: "s01" });
    await screen.findByText("80-89", { selector: ".big-score-range" });
    const summary = screen.getByText("How your score range is worked out");
    expect(summary.closest("details")).not.toHaveAttribute("open");
    await user.click(summary);
    expect(summary.closest("details")).toHaveAttribute("open");
    const weekTable = screen.getByRole("table", { name: "Week 12" });
    const project = within(weekTable).getByRole("row", { name: /Project scores/ });
    expect(within(project).getByText("Not recorded")).toBeInTheDocument();
    const adds = within(weekTable)
      .getAllByRole("row")
      .slice(1, 4)
      .map((row) => Number(within(row).getAllByRole("cell").at(-1)?.textContent));
    expect(adds.reduce((a, b) => a + b, 0)).toBeCloseTo(84.8, 5);
    expect(within(weekTable).getByRole("row", { name: /Score, in the 80-89 score range/ })).toHaveTextContent("84.8");
    expect(screen.getByRole("table", { name: "Term to date, weeks 1 to 12" })).toBeInTheDocument();
  });

  it("shows counts like '6 students in 80-89', marks the student's own score range in text, and counts no score", async () => {
    serve();
    renderApp("/app/student", { token: "s01" });
    expect(await screen.findByText("6 students in 80-89")).toBeInTheDocument();
    expect(screen.getByText("3 students in 90-100")).toBeInTheDocument();
    expect(screen.getByText("1 student in 0-79")).toBeInTheDocument();
    const own = screen.getByText("6 students in 80-89").closest("li") as HTMLElement;
    expect(within(own).getByText("Your score range")).toBeInTheDocument();
    expect(screen.getAllByText("Your score range")).toHaveLength(1);
    const none = screen.getByText("No score yet", { selector: ".score-range-label" }).closest("li") as HTMLElement;
    expect(within(none).getByText("1 student")).toBeInTheDocument();
  });

  it("shows the loading state first", async () => {
    mockApi(ACCOUNTS, (url) => (url.pathname.endsWith("/progress") ? new Promise<Response>(() => {}) : undefined));
    renderApp("/app/student", { token: "s01" });
    expect(await screen.findAllByRole("status")).not.toHaveLength(0);
  });

  it("shows an error state with a retry button that loads the screen", async () => {
    const user = userEvent.setup();
    let fail = true;
    serve({ progress: (w) => (fail ? json({ message: "Something went wrong." }, 500) : json(progress(w))) });
    renderApp("/app/student", { token: "s01" });
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/could not be loaded/)).toBeInTheDocument();
    assertNoBannedWords(pageText());
    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("80-89", { selector: ".big-score-range" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says 'No score yet' for a week with no score and still renders the rest", async () => {
    serve({
      progress: (w) =>
        json(progress(w, {
          score: null, scoreRange: null, gap: null, movement: null,
          breakdown: {
            week: { score: null, scoreRange: null, parts: [part("homework", "Homework", { earned: null, possible: null, effectiveWeight: 0, points: 0, missing: true })] },
            termToDate: { score: null, scoreRange: null, parts: [part("homework", "Homework", { earned: null, possible: null, effectiveWeight: 0, points: 0, missing: true })] },
          },
        })),
      distribution: (w) => json(distribution(w, { yourScoreRange: null })),
    });
    const user = userEvent.setup();
    renderApp("/app/student", { token: "s01" });
    expect(await screen.findByText("No score yet", { selector: ".big-score-range" })).toBeInTheDocument();
    expect(pageText()).not.toMatch(/points to/);
    expect(screen.getByText("6 students in 80-89")).toBeInTheDocument();
    expect(screen.getByText("You are here")).toBeInTheDocument();
    await user.click(screen.getByText("How your score range is worked out"));
    expect(screen.getAllByText("Not recorded").length).toBeGreaterThan(0);
    expect(screen.getAllByText("No score yet").length).toBeGreaterThan(1);
    assertNoBannedWords(pageText());
  });

  it("shows the forecast range as text with the exact caption, below the gap and movement", async () => {
    serve();
    renderApp("/app/student", { token: "s01" });
    expect(await screen.findByText("80-100 likely")).toBeInTheDocument();
    expect(screen.getByText(CAPTION)).toBeInTheDocument();
    expect(screen.getByText("As of week 12")).toBeInTheDocument();
    const movement = screen.getByText("Movement since last week: up one score range");
    const heading = screen.getByRole("heading", { level: 2, name: "Where you may finish this term" });
    expect(movement.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    assertNoBannedWords(pageText());
    expect(pageText()).not.toMatch(/\b[A-F][+-]?\s+(grade|band)\b/);
    expect(pageText()).not.toMatch(/slope|margin|standard deviation/i);
  });

  it("shows the unavailable message and no range or caption before three scored weeks", async () => {
    serve({ progress: (w) => json(progress(w, { forecast: UNAVAILABLE })) });
    renderApp("/app/student", { token: "s01" });
    expect(await screen.findByText("Forecast available after 2 more weeks of scores")).toBeInTheDocument();
    expect(screen.queryByText(CAPTION)).not.toBeInTheDocument();
    expect(pageText()).not.toMatch(/likely/);
  });

  it("shows the unavailable message for a student with no score", async () => {
    serve({ progress: (w) => json(progress(w, { score: null, scoreRange: null, gap: null, movement: null, forecast: UNAVAILABLE })) });
    renderApp("/app/student", { token: "s01" });
    expect(await screen.findByText("No score yet", { selector: ".big-score-range" })).toBeInTheDocument();
    expect(screen.getByText("Forecast available after 2 more weeks of scores")).toBeInTheDocument();
  });

  it("replaces the forecast with the final score range in week 16, with no projection caption", async () => {
    const user = userEvent.setup();
    serve({ progress: (w) => json(progress(w, w === 16 ? { forecast: FINAL } : {})) });
    renderApp("/app/student", { token: "s01" });
    await screen.findByText("80-100 likely");
    await user.selectOptions(screen.getByLabelText("Week"), "16");
    expect(await screen.findByText("Final score range: 80-89")).toBeInTheDocument();
    expect(screen.queryByText(CAPTION)).not.toBeInTheDocument();
    expect(screen.queryByText(/likely/)).not.toBeInTheDocument();
  });

  it("is usable by keyboard alone", async () => {
    const user = userEvent.setup();
    serve();
    renderApp("/app/student", { token: "s01" });
    await screen.findByText("80-89", { selector: ".big-score-range" });
    await user.tab(); // skip link
    await user.tab();
    expect(screen.getByRole("link", { name: "Home" })).toHaveFocus();
    await user.tab(); // Dark mode
    await user.tab(); // Sign out
    await user.tab();
    expect(screen.getByLabelText("Week")).toHaveFocus();
    await user.tab();
    const summary = screen.getByText("How your score range is worked out");
    expect(summary).toHaveFocus();
    // Enter or Space on a focused <summary> toggles it natively; jsdom does not model that, the e2e spec does.
  });
});
