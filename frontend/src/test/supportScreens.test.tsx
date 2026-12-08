import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assertNoBannedWords } from "../wording/bannedWords";
import { axeViolations } from "./axe";
import { json, mockApi, renderApp } from "./harness";

const LEVELS = {
  on: { key: "on_track", label: "On track", code: "+" },
  check: { key: "check_in", label: "Check-in could help", code: "avg" },
  rec: { key: "support_recommended", label: "Support recommended", code: "-" },
  pri: { key: "priority_support", label: "Priority support", code: "- -" },
};
const forecast = { state: "available", label: "70-89 likely", message: null, caption: "x" };
const row = (id: string, name: string, score: number, band: string, lower: number, level: keyof typeof LEVELS, focus: string | null, hours: number | null) => ({
  studentId: id,
  displayName: name,
  score,
  band: { label: band, lower, upper: lower + 9 },
  movement: "same band",
  forecast,
  level: LEVELS[level],
  focusArea: focus ? { key: "work_submitted", label: focus, goal: "Hand in the next 10 homework tasks to reach 80%." } : null,
  workload: { hours, band: hours === null ? "not_reported" : hours >= 60 ? "needs_support" : "on_track" },
  approval: hours === null ? "rejected" : "approved",
});
const STUDENTS = [
  row("s04", "Dara Whitfield", 75.1, "70-79", 70, "rec", "Work handed in", null),
  row("s10", "Jonas Reuter", 55.8, "0-59", 0, "pri", "Steady progress", null),
  row("s02", "Ben Halvorsen", 87.6, "80-89", 80, "rec", "Manageable workload", 72),
  row("s11", "Kiara Mensah", 94, "90-100", 90, "on", null, null),
];
const CLASS_VIEW = { classId: "c1", week: 11, students: STUDENTS };
const DIGEST = {
  groups: [
    {
      classId: "c1", className: "PHYS 204 Mechanics", week: 11, comparedWith: 10, header: "3 of 4 students have a focus area this week.", message: null,
      rows: [
        { studentId: "s10", displayName: "Jonas Reuter", classId: "c1", className: "PHYS 204 Mechanics", level: LEVELS.pri, focusArea: STUDENTS[1].focusArea,
          status: "still", statusLabel: "Still", progressNote: null, notes: 2, referrals: 0 },
        { studentId: "s07", displayName: "Greta Lindqvist", classId: "c1", className: "PHYS 204 Mechanics", level: LEVELS.on, focusArea: null,
          status: "back_on_track", statusLabel: "Back on track", progressNote: "Back on track this week.", notes: 0, referrals: 0 },
      ],
    },
    { classId: "c2", className: "DATA 118 Intro to Data", week: 11, comparedWith: 10, header: "0 of 24 students have a focus area this week.",
      message: "No students need a check-in this week", rows: [] },
  ],
};

type Overrides = { classView?: () => Response; digest?: () => Response };
function api(overrides: Overrides = {}) {
  return mockApi(undefined, (url) => {
    if (/^\/classes\/c1\/students$/.test(url.pathname)) return overrides.classView?.() ?? json(CLASS_VIEW);
    if (url.pathname === "/classes/c1/distribution/bands")
      return json({ bands: [{ label: "90-100", count: 1 }, { label: "80-89", count: 1 }, { label: "70-79", count: 1 }, { label: "0-59", count: 1 }], noScore: 0 });
    if (url.pathname === "/staff/digest") return overrides.digest?.() ?? json(DIGEST);
    return undefined;
  });
}

const CLASS_URL = "/app/instructor/class?class=c1&week=11";
const names = () => within(screen.getByRole("table")).getAllByRole("rowheader").map((h) => h.textContent);

afterEach(() => vi.unstubAllGlobals());

describe("class view", () => {
  it("lists every student with level text, code and a legend, and has no axe violations", async () => {
    api();
    renderApp(CLASS_URL, { token: "i1" });
    await screen.findByRole("table", { name: /every student/ });
    expect(names()).toEqual(["Ben Halvorsen", "Dara Whitfield", "Jonas Reuter", "Kiara Mensah"]);
    const dara = screen.getByRole("row", { name: /Dara Whitfield/ });
    expect(within(dara).getByText("Support recommended")).toBeVisible();
    expect(within(dara).getByText("Work handed in")).toBeVisible();
    expect(within(dara).getByText(/Not reported/)).toBeVisible();
    expect(within(screen.getByRole("row", { name: /Jonas/ })).getByText("(- -)")).toBeVisible();
    expect(screen.getByRole("heading", { level: 2, name: "Support levels" })).toBeVisible();
    expect(await axeViolations()).toEqual([]);
  });

  it("shows the band distribution for the week above the table", async () => {
    api();
    renderApp(CLASS_URL, { token: "i1" });
    const section = (await screen.findByRole("heading", { level: 2, name: "Score distribution, week 11" })).closest("section") as HTMLElement;
    expect(await within(section).findByText("1 student in 90-100")).toBeVisible();
    expect(within(section).getByText("1 student in 0-59")).toBeVisible();
  });

  it("links each student's name to that student's support report", async () => {
    api();
    renderApp(CLASS_URL, { token: "i1" });
    await screen.findByRole("table", { name: /every student/ });
    const link = within(screen.getByRole("table")).getByRole("link", { name: "Dara Whitfield" });
    expect(link.getAttribute("href")).toMatch(/^\/app\/instructor\/students\/s04\/support\?class=c1&week=11&back=/);
  });

  it("sorts from a header button and sets aria-sort", async () => {
    const user = userEvent.setup();
    api();
    renderApp(CLASS_URL, { token: "i1" });
    await screen.findByRole("table");
    expect(screen.getByRole("columnheader", { name: /Student/ })).toHaveAttribute("aria-sort", "ascending");
    await user.click(screen.getByRole("button", { name: "Score" }));
    expect(names()).toEqual(["Jonas Reuter", "Dara Whitfield", "Ben Halvorsen", "Kiara Mensah"]);
    expect(screen.getByRole("columnheader", { name: /Score/ })).toHaveAttribute("aria-sort", "ascending");
    await user.click(screen.getByRole("button", { name: /Score/ }));
    expect(names()).toEqual(["Kiara Mensah", "Ben Halvorsen", "Dara Whitfield", "Jonas Reuter"]);
    await user.click(screen.getByRole("button", { name: "Weekly hours" }));
    expect(names()[0]).toBe("Ben Halvorsen"); // 72 hours first, not-reported last
    await user.click(screen.getByRole("button", { name: "Support level" }));
    expect(names()[0]).toBe("Kiara Mensah");
  });

  it("combines the filters and names them when nothing matches", async () => {
    const user = userEvent.setup();
    api();
    renderApp(CLASS_URL, { token: "i1" });
    await screen.findByRole("table");
    await user.selectOptions(screen.getByLabelText("Support level"), "Support recommended");
    expect(names()).toEqual(["Ben Halvorsen", "Dara Whitfield"]);
    await user.selectOptions(screen.getByLabelText("Focus area"), "Manageable workload");
    expect(names()).toEqual(["Ben Halvorsen"]);
    await user.selectOptions(screen.getByLabelText("Band"), "70-79");
    expect(screen.getByText("No students match: Band 70-79, Support level Support recommended, Focus area Manageable workload.")).toBeVisible();
    expect(await axeViolations()).toEqual([]);
  });

  it("opens filtered to the level in the link", async () => {
    api();
    renderApp("/app/instructor/class?class=c1&week=11&level=priority_support", { token: "i1" });
    await screen.findByRole("table");
    expect(names()).toEqual(["Jonas Reuter"]);
  });

  it("shows a loading state, then an error with a retry", async () => {
    const user = userEvent.setup();
    let fail = true;
    api({ classView: () => (fail ? json({ message: "no" }, 500) : json(CLASS_VIEW)) });
    renderApp(CLASS_URL, { token: "i1" });
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    await screen.findByText("The class view could not be loaded.");
    expect(await axeViolations()).toEqual([]);
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("table");
  });

  it("shows an empty state when the class has no students", async () => {
    api({ classView: () => json({ ...CLASS_VIEW, students: [] }) });
    renderApp(CLASS_URL, { token: "i1" });
    await screen.findByText("No students in this class this week.");
    expect(await axeViolations()).toEqual([]);
  });

  it("uses no banned wording", async () => {
    api();
    renderApp(CLASS_URL, { token: "i1" });
    await screen.findByRole("table");
    assertNoBannedWords(document.body.textContent ?? "");
  });
});

describe("digest", () => {
  it("shows the header, the rows with status, counts and a link, and has no axe violations", async () => {
    api();
    renderApp("/app/instructor/digest", { token: "i1" });
    await screen.findByText("3 of 4 students have a focus area this week.");
    const table = screen.getByRole("table", { name: /PHYS 204 Mechanics, week 11/ });
    const order = within(table).getAllByRole("rowheader").map((h) => h.textContent);
    expect(order).toEqual(["Jonas Reuter", "Greta Lindqvist"]);
    const greta = within(table).getByRole("row", { name: /Greta Lindqvist/ });
    expect(within(greta).getByText("Back on track")).toBeVisible();
    expect(within(greta).getByText("Back on track this week.")).toBeVisible();
    const jonas = within(table).getByRole("row", { name: /Jonas Reuter/ });
    expect(within(jonas).getByText("Still")).toBeVisible();
    expect(within(jonas).getByRole("link", { name: "Students at Priority support (from the row for Jonas Reuter, PHYS 204 Mechanics)" })).toHaveAttribute(
      "href",
      "/app/instructor/class?class=c1&week=11&level=priority_support",
    );
    expect(screen.getByText("No students need a check-in this week")).toBeVisible();
    expect(await axeViolations()).toEqual([]);
    assertNoBannedWords(document.body.textContent ?? "");
  });

  it("shows a loading state, then an error with a retry", async () => {
    const user = userEvent.setup();
    let fail = true;
    api({ digest: () => (fail ? json({ message: "no" }, 500) : json(DIGEST)) });
    renderApp("/app/instructor/digest", { token: "i1" });
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    await screen.findByText("The digest could not be loaded.");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("3 of 4 students have a focus area this week.");
  });
});

describe("chip text", () => {
  it("reads with a separator and a bracketed code", async () => {
    api();
    renderApp(CLASS_URL, { token: "i1" });
    await screen.findByRole("table");
    const text = screen.getByRole("table").textContent ?? "";
    expect(text).toContain("Support recommended (-)");
    expect(text).toContain("Priority support (- -)");
    expect(text).toContain("Not reported (n/a)");
    expect(text).toContain("72 h, Needs support (-)");
  });
});

describe("who can open the support screens", () => {
  it.each(["/app/instructor/class", "/app/instructor/digest"])("sends a student from %s to their home and requests nothing", async (path) => {
    const fetchMock = api();
    renderApp(path, { token: "s01" });
    await screen.findByRole("heading", { level: 1, name: "My progress" });
    await waitFor(() => expect(window.location.pathname).toBe("/app/student"));
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => /\/staff\/digest|\/classes\/[^/]+\/students$/.test(u))).toBe(false);
  });

  it("links to both from the instructor home", async () => {
    api();
    renderApp("/app/instructor", { token: "i1" });
    expect(await screen.findByRole("link", { name: "Class view" })).toHaveAttribute("href", "/app/instructor/class");
    expect(screen.getByRole("link", { name: "Digest" })).toHaveAttribute("href", "/app/instructor/digest");
  });
});
