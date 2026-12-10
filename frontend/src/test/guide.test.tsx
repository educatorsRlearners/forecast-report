import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import content from "../guide/content.json";
import { assertNoBannedWords } from "../wording/bannedWords";
import { axeViolations, headingOrderViolations } from "./axe";
import { ACCOUNTS, json, mockApi, renderApp } from "./harness";

const PAGES = ["Credit hours", "Planning a week", "Office hours", "Reading your progress", "Using resources", "Glossary"];
const SETTINGS = { credits: 3, class_time: 3, study_ratio: 2.5, activity_types: [], ready: true };
const NOT_READY = { credits: null, class_time: null, study_ratio: 2, activity_types: [], ready: false };
const SCHEDULE = { credits: 16, courses: [{ name: "PHYS 204", credits: 4, thisClass: true }, { name: "MATH 101", credits: 12, thisClass: false }] };
const UNAVAILABLE = "Forecast available after 3 weeks of scores";

const row = (n: number, total: number | null) => ({ week_number: n, source: total === null ? "none" : "baseline", total, hours: {} });

function commitments(over: object = {}) {
  return {
    studentId: "s01",
    schedule: SCHEDULE,
    baseline: { id: "c1-b1", status: "approved", effective_from_week: 1 },
    activeBaseline: { id: "c1-b1", status: "approved", effective_from_week: 1 },
    weeklyUpdates: [],
    byWeek: [row(10, 52), row(11, 54.5), row(12, 50), row(13, 50)],
    editableWeeks: [11, 12],
    ...over,
  };
}

function progress(over: object = {}) {
  return {
    classId: "c1", studentId: "s01", week: 12, score: 84.8,
    band: { label: "80-89", lower: 80, upper: 89 },
    gap: { points: 5.2, nextBand: "90-100" },
    movement: "same band",
    forecast: { state: "available", label: "70-89 likely", message: null, caption: "A projection." },
    breakdown: { week: { score: null, band: null, parts: [] }, termToDate: { score: null, band: null, parts: [] } },
    ...over,
  };
}

const NO_NUMBERS = {
  settings: NOT_READY,
  commitments: commitments({ schedule: null, baseline: null, activeBaseline: null, byWeek: [row(12, null)], editableWeeks: [11, 12] }),
  progress: progress({ score: null, band: null, gap: null, movement: null, forecast: { state: "unavailable", label: null, message: UNAVAILABLE, caption: null } }),
};

type Answers = { settings?: unknown; commitments?: unknown; progress?: unknown; status?: number };

function serve({ settings = SETTINGS, commitments: mine = commitments(), progress: prog = progress(), status = 200 }: Answers = {}) {
  return mockApi(ACCOUNTS, (url) => {
    if (url.pathname === "/classes/c1/commitments/settings") return json(settings, status);
    if (url.pathname === "/me/commitments") return json(mine, status);
    if (url.pathname === "/classes/c1/students/s01/progress") return json(prog, status);
    return undefined;
  });
}

const text = () => document.body.textContent ?? "";

async function openGuide(path = "/app/student/guide") {
  renderApp(path, { token: "s01" });
  await screen.findByRole("heading", { level: 1, name: "Guide" });
  await screen.findByRole("navigation", { name: "Guide contents" });
}

/** Checks every Guide screen shares: six pages in order, wording rules, no empty or broken numbers, axe. */
async function expectSoundGuide() {
  expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(PAGES);
  const contents = within(screen.getByRole("navigation", { name: "Guide contents" })).getAllByRole("link");
  expect(contents.map((a) => a.textContent)).toEqual(PAGES);
  expect(contents.map((a) => a.getAttribute("href"))).toEqual(content.pages.map((p) => `#${p.id}`));
  expect(text()).not.toMatch(/\b(undefined|NaN|null)\b|\{\w+\}/);
  expect(text()).not.toMatch(/= +hours|: +credits|x +hours/);
  expect(text()).not.toMatch(/first[- ]?gen/i);
  assertNoBannedWords(`${text()} ${document.title}`);
  expect(await axeViolations()).toEqual([]);
  expect(await headingOrderViolations()).toEqual([]);
}

afterEach(() => {
  vi.unstubAllGlobals();
  window.location.hash = "";
});

describe("student Guide", () => {
  it("shows six pages with the student's own numbers, using the class's study ratio", async () => {
    serve();
    await openGuide();
    expect(screen.getByText("This class: 3 credits x 2.5 hours = 7.5 hours a week.")).toBeVisible();
    expect(screen.getByText("All your classes: 16 credits x 2.5 hours = 40 hours a week.")).toBeVisible();
    // The latest reported week on My week is the current week, 12.
    expect(screen.getByText("Your latest week on My week, week 12, adds up to 50 hours.")).toBeVisible();
    expect(screen.getByText("Your band is 80-89. You need 5.2 points to reach 90-100.")).toBeVisible();
    expect(screen.getByText("Your forecast: 70-89 likely.")).toBeVisible();
    expect(screen.queryByText(content.addCommitments)).toBeNull();
    expect(screen.getByRole("link", { name: "See the services on the Resources screen" })).toHaveAttribute("href", "/app/student/resources");
    const terms = screen.getAllByRole("term").map((dt) => dt.textContent);
    expect(terms).toEqual(expect.arrayContaining(["Credit", "Syllabus", "Office hours", "Adviser", "Academic standing", "Term", "Prerequisite", "GPA"]));
    expect(screen.queryByRole("alert")).toBeNull();
    await expectSoundGuide();
  });

  it("says when the student is in the top band, and shows the final band once the term is over", async () => {
    serve({
      progress: progress({
        band: { label: "90-100", lower: 90, upper: 100 },
        gap: null,
        forecast: { state: "final", label: "Final band: 90-100", message: null, caption: null },
      }),
    });
    await openGuide();
    expect(screen.getByText("Your band is 90-100. That is the top band.")).toBeVisible();
    expect(screen.getByText("The term is over, so there is no forecast. Final band: 90-100.")).toBeVisible();
  });

  it("shows worked examples, the forecast message from the API, and the commitments line when numbers are missing", async () => {
    serve(NO_NUMBERS);
    await openGuide();
    expect(screen.getByText("For example: 3 credits x 2 hours = 6 hours a week.")).toBeVisible();
    expect(screen.getByText("With 15 credits in all: 15 credits x 2 hours = 30 hours a week.")).toBeVisible();
    expect(screen.getByRole("link", { name: content.addCommitments })).toHaveAttribute("href", "/app/student/commitments");
    expect(screen.getByText(/For example, a score of 84 is in the band 80-89/)).toBeVisible();
    expect(screen.getByText(UNAVAILABLE)).toBeVisible();
    expect(screen.queryByText(/^Your band is/)).toBeNull();
    await expectSoundGuide();
  });

  it("keeps its text and worked examples, with a plain error line, when the numbers fail to load", async () => {
    serve({ status: 500, settings: { message: "boom" }, commitments: { message: "boom" }, progress: { message: "boom" } });
    await openGuide();
    expect(screen.getByRole("alert")).toHaveTextContent(content.error);
    expect(screen.getByText("For example: 3 credits x 2 hours = 6 hours a week.")).toBeVisible();
    expect(screen.getByText(content.addCommitments)).toBeVisible();
    await expectSoundGuide();
  });

  it("requests only the signed-in student's own data", async () => {
    const fetchMock = serve();
    await openGuide();
    const urls = fetchMock.mock.calls.map(([input]) => String(input));
    expect(urls).toEqual(expect.arrayContaining(["/me/commitments?classId=c1&studentId=s01", "/classes/c1/students/s01/progress?week=12"]));
    for (const url of urls) {
      // Class-wide settings and the week list hold no student data; everything else names s01.
      if (["/me", "/classes/c1/commitments/settings", "/classes/c1/bootstrap"].includes(url)) continue;
      const ids = [...url.matchAll(/students\/([^/?]+)|studentId=([^&]+)/g)].map((m) => m[1] ?? m[2]);
      expect(ids, url).toEqual(["s01"]);
    }
  });

  it("is linked from the student home page", async () => {
    const user = userEvent.setup();
    serve();
    renderApp("/app/student", { token: "s01" });
    await user.click(await screen.findByRole("link", { name: "Guide" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Guide" })).toBeVisible();
  });

  it("opens on the page named in the address", async () => {
    serve();
    await openGuide("/app/student/guide#credit-hours");
    expect(screen.getByRole("heading", { level: 2, name: "Credit hours" })).toHaveFocus();
  });

  it("moves focus to each page heading from the contents list, by keyboard", async () => {
    const user = userEvent.setup();
    serve();
    await openGuide();
    const contents = within(screen.getByRole("navigation", { name: "Guide contents" })).getAllByRole("link");
    for (const [i, name] of PAGES.entries()) {
      contents[i].focus();
      await user.keyboard("{Enter}");
      expect(screen.getByRole("heading", { level: 2, name })).toHaveFocus();
    }
  });

  it("sends an instructor or advisor to the access page and requests no student numbers", async () => {
    for (const token of ["i1", "adv1"]) {
      const fetchMock = serve();
      const { unmount } = renderApp("/app/student/guide", { token });
      expect(await screen.findByRole("heading", { level: 1, name: "You do not have access to this page" })).toBeVisible();
      expect(screen.getByRole("link", { name: "Go to your home page" })).toBeVisible();
      const urls = fetchMock.mock.calls.map(([input]) => String(input));
      expect(urls.filter((u) => /commitments|progress|students/.test(u))).toEqual([]);
      unmount();
      window.sessionStorage.clear();
      vi.unstubAllGlobals();
    }
  });
});
