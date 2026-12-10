import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNTS, renderApp } from "./harness";
import { assertNoBannedWords } from "../wording/bannedWords";
import { emptyForm, minimums, plannedTotal, validate } from "../commitments/form";
import type { FormState } from "../commitments/form";
import { fieldLabel, valueLines } from "../commitments/labels";
import realChangeLog from "./fixtures/change-log.json";

const TYPES = [
  { id: "club_sport", label: "Club sport", hidden: false },
  { id: "volunteering", label: "Volunteering", hidden: false },
  { id: "old_type", label: "Old type", hidden: true },
];
const READY = { credits: 3, class_time: 3, study_ratio: 2, activity_types: TYPES, ready: true };

function weekRow(n: number, over: Record<string, unknown> = {}) {
  return {
    week_number: n,
    source: "none",
    total: null,
    band: null,
    hours: { work: 0, childcare: 0, eldercare: 0, activities: [], other_classes: [], study_this: 0, study_other: 0 },
    ...over,
  };
}

function commitments(over: Record<string, unknown> = {}) {
  return { studentId: "s01", baseline: null, activeBaseline: null, weeklyUpdates: [], byWeek: [weekRow(15), weekRow(16)], editableWeeks: [15, 16], ...over };
}

function baseline(over: Record<string, unknown> = {}) {
  return {
    id: "c1-b1",
    student_id: "s01",
    work_hours: 10,
    childcare_hours: 0,
    eldercare_hours: 0,
    activities: [],
    other_classes: [],
    study_this_hours: 6,
    study_other_hours: 0,
    status: "pending",
    effective_from_week: null,
    message: null,
    ...over,
  };
}

type Handler = (init?: RequestInit) => unknown | Response;

function mockServer(routes: Record<string, Handler>) {
  const calls: { key: string; body: unknown }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const auth = new Headers(init?.headers).get("Authorization") ?? "";
    const code = auth.replace(/^Bearer /, "");
    if (url === "/me") {
      const me = ACCOUNTS[code];
      return me ? Response.json(me) : new Response("{}", { status: 401 });
    }
    const path = url.split("?")[0];
    const key = `${method} ${path}`;
    calls.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const handler = routes[key];
    if (!handler) return new Response(JSON.stringify({ message: `unmocked ${key}` }), { status: 404 });
    const result = handler(init);
    return result instanceof Response ? result : Response.json(result);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("commitments form rules", () => {
  const settings = READY;
  const ok = (over: Partial<FormState> = {}): FormState => ({ ...emptyForm(), studyThis: "6", ...over });

  it("accepts a valid baseline", () => {
    expect(validate(ok(), settings, true)).toEqual({});
  });

  it.each([
    [{ work: "80.5" }, "work"],
    [{ work: "10.25" }, "work"],
    [{ childcare: "81" }, "childcare"],
    [{ eldercare: "-1" }, "eldercare"],
    [{ work: "abc" }, "work"],
    [{ activities: [{ type: "club_sport", hours: "41" }] }, "activities.0.hours"],
    [{ activities: [{ type: "", hours: "2" }] }, "activities.0.type"],
    [{ otherClasses: [{ name: "x".repeat(41), credits: "3", classTime: "3" }] }, "otherClasses.0.name"],
    [{ otherClasses: [{ name: "", credits: "3", classTime: "3" }] }, "otherClasses.0.name"],
    [{ otherClasses: [{ name: "BIO", credits: "11", classTime: "3" }], studyOther: "99" }, "otherClasses.0.credits"],
    [{ otherClasses: [{ name: "BIO", credits: "3", classTime: "21" }], studyOther: "99" }, "otherClasses.0.classTime"],
  ] as [Partial<FormState>, string][])("flags %j at %s", (patch, key) => {
    expect(validate(ok(patch), settings, true)[key]).toBeTruthy();
  });

  it("holds the minimums: ratio times this class's credits, and times the other classes' credits", () => {
    const state = ok({ otherClasses: [{ name: "BIO", credits: "4", classTime: "4" }, { name: "MAT", credits: "8", classTime: "3" }] });
    expect(minimums(state, settings)).toEqual({ thisClass: 6, otherClasses: 24, otherCredits: 12 });
    expect(validate({ ...state, studyOther: "23.5" }, settings, true).studyOther).toMatch(/at least 24/);
    expect(validate({ ...state, studyOther: "24" }, settings, true).studyOther).toBeUndefined();
    expect(validate(ok({ studyThis: "5.5" }), settings, true).studyThis).toMatch(/at least 6/);
    expect(minimums(ok(), settings).otherClasses).toBe(0);
  });

  it("refuses a planned week over 120 hours and names the total", () => {
    const state = ok({ work: "80", childcare: "40" });
    expect(plannedTotal(state, 3)).toBe(129);
    expect(validate(state, settings, true).total).toMatch(/129 hours/);
    expect(validate(ok({ work: "80", childcare: "31" }), settings, true).total).toBeUndefined();
  });
});

describe("My commitments screen", () => {
  beforeEach(() => undefined);

  it("says not ready yet when the instructor has not set credits and class time", async () => {
    mockServer({
      "GET /classes/c1/commitments/settings": () => ({ ...READY, credits: null, ready: false }),
      "GET /me/commitments": () => commitments(),
    });
    renderApp("/app/student/commitments", { token: "s01" });
    expect(await screen.findByText(/Not ready yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Send for approval/ })).not.toBeInTheDocument();
  });

  it("tells the student they are expected to study for all their classes, and lists the registrar's classes", async () => {
    const schedule = {
      credits: 15,
      courses: [
        { name: "PHYS 204 · Mechanics", credits: 3, thisClass: true },
        { name: "MATH 201 · Calculus II", credits: 4, thisClass: false },
        { name: "CHEM 101 · General Chemistry", credits: 4, thisClass: false },
        { name: "ENGL 110 · Academic Writing", credits: 4, thisClass: false },
      ],
    };
    mockServer({
      "GET /classes/c1/commitments/settings": () => READY,
      "GET /me/commitments": () => commitments({ schedule }),
    });
    renderApp("/app/student/commitments", { token: "s01" });
    const note = await screen.findByTestId("study-expectation");
    expect(note).toHaveTextContent("You are expected to study for all of your classes, not only this one.");
    expect(note).toHaveTextContent("Plan about 2 hours of study a week outside class for each credit you take.");
    expect(note).toHaveTextContent("registered for 15 credits (PHYS 204 · Mechanics, 3; MATH 201 · Calculus II, 4;");
    expect(note).toHaveTextContent("at least 30 hours of study a week across all of them");
    // The other classes are the registrar's: listed, not entered, and the floor follows their 12 credits.
    const classes = screen.getByTestId("registrar-classes");
    expect(classes).toHaveTextContent("These come from your registrar schedule, so you do not enter them.");
    expect(classes).toHaveTextContent("MATH 201 · Calculus II: 4 credits, 4 hours of class a week");
    expect(classes).not.toHaveTextContent("PHYS 204");
    expect(screen.queryByRole("button", { name: "Add another class" })).not.toBeInTheDocument();
    expect(screen.getByText(/Your other classes add up to 12 credits, so plan at least 24 hours/)).toBeInTheDocument();
  });

  it("shows guidance with the student's numbers, updates it live, and blocks a plan that falls short", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /classes/c1/commitments/settings": () => READY,
      "GET /me/commitments": () => commitments(),
      "PUT /me/commitments/baseline": () => commitments({ baseline: baseline() }),
    });
    renderApp("/app/student/commitments", { token: "s01" });
    expect(await screen.findByText(/Your 3-credit class expects at least 6 hours/)).toBeInTheDocument();
    expect(screen.getByText(/no minimum here/)).toBeInTheDocument();
    expect(screen.getByText(/Study means reading, homework, projects and reviewing on your own/)).toBeInTheDocument();
    // The study notice links to the Guide's Credit hours page (#228).
    expect(within(screen.getByTestId("study-expectation")).getByRole("link", { name: "Read the Guide on credit hours" })).toHaveAttribute(
      "href",
      "/app/student/guide#credit-hours",
    );

    await user.click(screen.getByRole("button", { name: "Add another class" }));
    await user.clear(screen.getByLabelText("Other class 1 name or code"));
    await user.type(screen.getByLabelText("Other class 1 name or code"), "BIO 101");
    const credits = screen.getByLabelText("Other class 1 credits");
    await user.clear(credits);
    await user.type(credits, "10");
    expect(screen.getByText(/add up to 10 credits, so plan at least 20 hours/)).toBeInTheDocument();
    expect(screen.getByText(/at least 20 hours of study outside class for them. These are minimums; many students need more./)).toBeInTheDocument();

    // The study hours start at the minimum and rise with it, so the plan cannot fall short.
    expect(screen.getByLabelText("Study for this class, hours a week")).toHaveValue(6);
    expect(screen.getByLabelText("Study for other classes, hours a week")).toHaveValue(20);
    await user.clear(screen.getByLabelText("Study for other classes, hours a week"));
    await user.type(screen.getByLabelText("Study for other classes, hours a week"), "5");
    await user.tab();
    expect(screen.getByLabelText("Study for other classes, hours a week")).toHaveValue(20);
    await user.click(screen.getByRole("button", { name: /Send for approval/ }));
    await waitFor(() => expect(server.calls.some((c) => c.key === "PUT /me/commitments/baseline")).toBe(true));
    const sent = server.calls.find((c) => c.key === "PUT /me/commitments/baseline")?.body as Record<string, unknown>;
    expect(sent).toMatchObject({ study_this: 6, study_other: 20, other_classes: [{ name: "BIO 101", credits: 10, class_time: 0 }] });
    expect(await screen.findByText("Pending approval")).toBeInTheDocument();
  });

  it("shows the planned total and refuses a week over 120 hours", async () => {
    const user = userEvent.setup();
    mockServer({
      "GET /classes/c1/commitments/settings": () => READY,
      "GET /me/commitments": () => commitments(),
    });
    renderApp("/app/student/commitments", { token: "s01" });
    await user.clear(await screen.findByLabelText("Work, hours a week"));
    await user.type(screen.getByLabelText("Work, hours a week"), "80");
    await user.clear(screen.getByLabelText("Child care, hours a week"));
    await user.type(screen.getByLabelText("Child care, hours a week"), "40");
    await user.clear(screen.getByLabelText("Study for this class, hours a week"));
    await user.type(screen.getByLabelText("Study for this class, hours a week"), "6");
    await user.click(screen.getByRole("button", { name: /Send for approval/ }));
    expect(await screen.findByText(/adds up to 129 hours, more than the 120-hour limit/)).toBeInTheDocument();
  });

  it("stops at ten activities and ten other classes, and offers only types from the list", async () => {
    const user = userEvent.setup();
    mockServer({
      "GET /classes/c1/commitments/settings": () => READY,
      "GET /me/commitments": () => commitments(),
    });
    renderApp("/app/student/commitments", { token: "s01" });
    const add = await screen.findByRole("button", { name: "Add an activity" });
    for (let i = 0; i < 10; i += 1) await user.click(add);
    expect(add).toBeDisabled();
    expect(screen.getByText(/most activities you can/)).toBeInTheDocument();
    const select = screen.getByLabelText("Activity 1 type");
    const options = within(select).getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["Choose a type", "Club sport", "Volunteering"]);
    const addClass = screen.getByRole("button", { name: "Add another class" });
    for (let i = 0; i < 10; i += 1) await user.click(addClass);
    expect(addClass).toBeDisabled();
  });

  it("keeps a hidden type selectable only on entries that already use it", async () => {
    mockServer({
      "GET /classes/c1/commitments/settings": () => READY,
      "GET /me/commitments": () => commitments({ baseline: baseline({ activities: [{ type: "old_type", hours: 2 }] }) }),
    });
    renderApp("/app/student/commitments", { token: "s01" });
    const select = await screen.findByLabelText("Activity 1 type");
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toContain("Old type");
    expect(select).toHaveValue("old_type");
  });

  it("shows the pending status, then the decision and message, without any banned wording", async () => {
    mockServer({
      "GET /classes/c1/commitments/settings": () => READY,
      "GET /me/commitments": () =>
        commitments({ baseline: baseline({ status: "approved", effective_from_week: 3, message: "Thanks, that looks right." }) }),
    });
    renderApp("/app/student/commitments", { token: "s01" });
    expect(await screen.findByText("Approved from week 3")).toBeInTheDocument();
    expect(screen.getByText("Thanks, that looks right.")).toBeInTheDocument();
    assertNoBannedWords(document.body.textContent ?? "");
  });

  it("words the other-classes minimum accurately when a class has no credits yet", async () => {
    const user = userEvent.setup();
    mockServer({ "GET /classes/c1/commitments/settings": () => READY, "GET /me/commitments": () => commitments() });
    renderApp("/app/student/commitments", { token: "s01" });
    expect(await screen.findByText("You have not added other classes, so there is no minimum here.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add another class" }));
    expect(screen.queryByText(/You have not added other classes/)).not.toBeInTheDocument();
    expect(screen.getByText("The other classes you added have no credits yet, so there is no minimum here.")).toBeInTheDocument();
  });

  it("moves focus to the first invalid field, then to the result, after Send", async () => {
    const user = userEvent.setup();
    mockServer({
      "GET /classes/c1/commitments/settings": () => READY,
      "GET /me/commitments": () => commitments(),
      "PUT /me/commitments/baseline": () => commitments({ baseline: baseline() }),
    });
    renderApp("/app/student/commitments", { token: "s01" });
    const study = await screen.findByLabelText("Study for this class, hours a week");
    expect(study).toHaveValue(6);
    const work = screen.getByLabelText("Work, hours a week");
    await user.clear(work);
    await user.type(work, "90");
    await user.click(screen.getByRole("button", { name: /Send for approval/ }));
    await waitFor(() => expect(work).toHaveFocus());
    await user.clear(work);
    await user.type(work, "0");
    await user.click(screen.getByRole("button", { name: /Send for approval/ }));
    const status = await screen.findByText("Sent. Your instructor will decide on it.");
    await waitFor(() => expect(status).toHaveFocus());
  });

  it("moves focus to the error message after a server refusal", async () => {
    const user = userEvent.setup();
    mockServer({
      "GET /classes/c1/commitments/settings": () => READY,
      "GET /me/commitments": () => commitments(),
      "PUT /me/commitments/baseline": () => new Response(JSON.stringify({ message: "Not now." }), { status: 422 }),
    });
    renderApp("/app/student/commitments", { token: "s01" });
    await user.clear(await screen.findByLabelText("Study for this class, hours a week"));
    await user.type(screen.getByLabelText("Study for this class, hours a week"), "6");
    await user.click(screen.getByRole("button", { name: /Send for approval/ }));
    const alert = await screen.findByText("Not now.");
    await waitFor(() => expect(alert).toHaveFocus());
  });

  it("shows a server refusal inline", async () => {
    const user = userEvent.setup();
    mockServer({
      "GET /classes/c1/commitments/settings": () => READY,
      "GET /me/commitments": () => commitments(),
      "PUT /me/commitments/baseline": () => new Response(JSON.stringify({ message: "Study for this class must be at least 6 hours a week." }), { status: 422 }),
    });
    renderApp("/app/student/commitments", { token: "s01" });
    await user.clear(await screen.findByLabelText("Study for this class, hours a week"));
    await user.type(screen.getByLabelText("Study for this class, hours a week"), "6");
    await user.click(screen.getByRole("button", { name: /Send for approval/ }));
    expect(await screen.findByText("Study for this class must be at least 6 hours a week.")).toBeInTheDocument();
  });

  it("is closed to an instructor", async () => {
    mockServer({});
    renderApp("/app/student/commitments", { token: "i1" });
    expect(await screen.findByRole("heading", { level: 1, name: "You do not have access to this page" })).toBeInTheDocument();
  });
});

const DISTRIBUTION = {
  week: 16,
  not_reported: 4,
  you_reported: true,
  categories: [
    {
      key: "work",
      label: "Work",
      ranges: [
        { label: "0", count: 1, mine: false },
        { label: "1–5", count: 0, mine: false },
        { label: "6–15", count: 3, mine: true },
        { label: "16+", count: 2, mine: false },
      ],
    },
  ],
};

describe("My week screen", () => {
  it("shows the comparison as a table that marks the student's own range in words", async () => {
    mockServer({
      "GET /classes/c1/commitments/settings": () => READY,
      "GET /me/commitments": () => commitments(),
      "GET /classes/c1/distribution/time": () => DISTRIBUTION,
    });
    renderApp("/app/student/week", { token: "s01" });
    expect(await screen.findByRole("heading", { level: 2, name: "How my week compares" })).toBeInTheDocument();
    const table = await screen.findByRole("table", { name: /Work, hours a week/ });
    const rows = within(table).getAllByRole("row");
    const mine = rows.filter((r) => within(r).queryByText("Your range"));
    expect(mine).toHaveLength(1);
    expect(within(mine[0]).getByRole("rowheader")).toHaveTextContent("6–15");
    expect(screen.getByText(/Not reported: 4 students/)).toBeInTheDocument();
    expect(screen.getByText(/no approved commitments for week 16 yet, so it cannot be changed/)).toBeInTheDocument();
  });

  it("saves a weekly change for an approved week and sends no study plan", async () => {
    const user = userEvent.setup();
    const row = weekRow(16, {
      source: "baseline",
      total: 19,
      hours: { work: 10, childcare: 0, eldercare: 0, activities: [], other_classes: [], study_this: 6, study_other: 0 },
    });
    const server = mockServer({
      "GET /classes/c1/commitments/settings": () => READY,
      "GET /me/commitments": () => commitments({ byWeek: [weekRow(15), row] }),
      "GET /classes/c1/distribution/time": () => DISTRIBUTION,
      "PUT /me/commitments/weeks/16": () => commitments({ byWeek: [weekRow(15), { ...row, source: "weekly", hours: { ...row.hours, work: 25 } }] }),
    });
    renderApp("/app/student/week", { token: "s01" });
    const work = await screen.findByLabelText("Work, hours a week");
    await user.clear(work);
    await user.type(work, "25");
    await user.click(screen.getByRole("button", { name: "Save week 16" }));
    expect(await screen.findByText("Saved for week 16.")).toBeInTheDocument();
    const sent = server.calls.find((c) => c.key === "PUT /me/commitments/weeks/16")?.body as Record<string, unknown>;
    expect(sent.work).toBe(25);
    expect(sent).not.toHaveProperty("study_this");
  });
});

const PENDING = {
  baseline: baseline({
    id: "c1-b3",
    student_id: "s03",
    activities: [{ type: "club_sport", hours: 6 }],
    other_classes: [{ name: "BIO 101", credits: 4, class_time: 4 }],
    work_hours: 30,
    study_other_hours: 8,
  }),
  student_id: "s03",
  display_name: "Priya Nair",
  weekly_total: 72,
  workload_band: "needs_support",
  flagged: true,
};

describe("Approvals screen", () => {
  function approvals(extra: Record<string, Handler> = {}) {
    return mockServer({
      "GET /classes": () => [{ id: "c1", name: "Statistics", instructor_id: "i1", term_id: "t1" }],
      "GET /classes/c1/commitments/pending": () => [PENDING],
      "GET /classes/c1/commitments/settings": () => READY,
      "GET /classes/c1/commitments/weekly-updates": () => [],
      "GET /classes/c1/commitments/change-log": () => [
        { id: "c1-log1", actor_id: "s03", actor_role: "student", action: "baseline.submit", student_id: "s03", week_id: null, old_values: null, new_values: { work_hours: 30 }, at: "2025-11-07T20:31:00Z" },
      ],
      "GET /login/options": () => ({ classes: [{ id: "c1", name: "Statistics", instructor_id: "i1", students: [{ id: "s03", display_name: "Priya Nair" }] }] }),
      ...extra,
    });
  }

  it("lists each pending baseline with sections, types, other classes, total and band", async () => {
    approvals();
    renderApp("/app/instructor/approvals", { token: "i1" });
    const card = await screen.findByRole("article", { name: "Priya Nair" });
    expect(within(card).getByText(/Needs support: 72 hours a week/)).toBeInTheDocument();
    expect(within(card).getByText("Club sport: 6 hours")).toBeInTheDocument();
    expect(within(card).getByText(/BIO 101: 4 credits, 4 hours of class time/)).toBeInTheDocument();
    expect(within(card).getByRole("row", { name: /Study, other classes 8/ })).toBeInTheDocument();
    expect(within(card).getByRole("row", { name: /Weekly total 72/ })).toBeInTheDocument();
  });

  it("blocks a message over 500 characters and sends the decision with the week and message", async () => {
    const user = userEvent.setup();
    const server = approvals({ "POST /classes/c1/commitments/baselines/c1-b3/decide": () => baseline({ status: "approved" }) });
    renderApp("/app/instructor/approvals", { token: "i1" });
    const card = await screen.findByRole("article", { name: "Priya Nair" });
    const message = within(card).getByLabelText(/Message to the student/);
    await user.click(message);
    await user.paste("x".repeat(501));
    expect(within(card).getByText(/501 of 500 characters/)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Approve Priya Nair" })).toBeDisabled();
    await user.clear(message);
    await user.type(message, "Welcome");
    await user.type(within(card).getByLabelText(/Counts from week/), "4");
    await user.click(within(card).getByRole("button", { name: "Approve Priya Nair" }));
    await waitFor(() => expect(server.calls.some((c) => c.key === "POST /classes/c1/commitments/baselines/c1-b3/decide")).toBe(true));
    expect(server.calls.find((c) => c.key.startsWith("POST"))?.body).toEqual({ decision: "approved", effectiveFromWeek: 4, message: "Welcome" });
  });

  it("filters the change log by student", async () => {
    const user = userEvent.setup();
    const server = approvals();
    renderApp("/app/instructor/approvals", { token: "i1" });
    const table = await screen.findByRole("table", { name: /Every submission, decision/ });
    expect(within(table).getByText("Submitted a baseline")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Show changes for"), "s03");
    await waitFor(() => expect(server.calls.filter((c) => c.key === "GET /classes/c1/commitments/change-log").length).toBeGreaterThan(1));
  });

  it("shows a readable message next to the week field when the API refuses the week", async () => {
    const user = userEvent.setup();
    approvals({
      "POST /classes/c1/commitments/baselines/c1-b3/decide": () => new Response(JSON.stringify({ message: "Choose a week from 1 to 16." }), { status: 422 }),
    });
    renderApp("/app/instructor/approvals", { token: "i1" });
    const card = await screen.findByRole("article", { name: "Priya Nair" });
    const week = within(card).getByLabelText(/Counts from week/);
    await user.type(week, "12");
    await user.click(within(card).getByRole("button", { name: "Approve Priya Nair" }));
    expect(await within(card).findByText("Choose a week from 1 to 16.")).toBeInTheDocument();
    expect(week).toHaveAttribute("aria-invalid", "true");
    expect(card).not.toHaveTextContent("effectiveFromWeek");
  });

  it("marks a week outside the term invalid before sending", async () => {
    const user = userEvent.setup();
    const server = approvals();
    renderApp("/app/instructor/approvals", { token: "i1" });
    const card = await screen.findByRole("article", { name: "Priya Nair" });
    const week = within(card).getByLabelText(/Counts from week/);
    await user.type(week, "99");
    expect(week).toHaveAttribute("aria-invalid", "true");
    expect(within(card).getByText("Enter a whole week from 1 to 16.")).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Approve Priya Nair" })).toBeDisabled();
    expect(server.calls.some((c) => c.key.startsWith("POST"))).toBe(false);
  });

  it("announces an approval and moves focus to the queue heading", async () => {
    const user = userEvent.setup();
    let pending = [PENDING];
    approvals({
      "GET /classes/c1/commitments/pending": () => pending,
      "POST /classes/c1/commitments/baselines/c1-b3/decide": () => {
        pending = [];
        return baseline({ status: "approved", effective_from_week: 4 });
      },
    });
    renderApp("/app/instructor/approvals", { token: "i1" });
    const card = await screen.findByRole("article", { name: "Priya Nair" });
    await user.type(within(card).getByLabelText(/Counts from week/), "4");
    await user.click(within(card).getByRole("button", { name: "Approve Priya Nair" }));
    expect(await screen.findByText("Approved Priya Nair's commitments, counting from week 4.")).toBeInTheDocument();
    expect(screen.getByText(/Approved Priya Nair/).closest("[role=status]")).not.toBeNull();
    await waitFor(() => expect(screen.queryByRole("article", { name: "Priya Nair" })).not.toBeInTheDocument());
    expect(screen.getByRole("heading", { level: 2, name: "Waiting for a decision" })).toHaveFocus();
  });

  it("announces a rejection", async () => {
    const user = userEvent.setup();
    approvals({ "POST /classes/c1/commitments/baselines/c1-b3/decide": () => baseline({ status: "rejected" }) });
    renderApp("/app/instructor/approvals", { token: "i1" });
    const card = await screen.findByRole("article", { name: "Priya Nair" });
    await user.click(within(card).getByRole("button", { name: "Reject Priya Nair" }));
    expect(await screen.findByText("Rejected Priya Nair's commitments.")).toBeInTheDocument();
  });

  it("asks before reversing a weekly change, announces it, and shows every category", async () => {
    const user = userEvent.setup();
    let live = true;
    const server = approvals({
      "GET /classes/c1/commitments/weekly-updates": () =>
        live
          ? [
              {
                student_id: "s03",
                display_name: "Priya Nair",
                update: {
                  id: "c1-u1",
                  student_id: "s03",
                  week_id: "w16",
                  week_number: 16,
                  work_hours: 20,
                  childcare_hours: 5,
                  eldercare_hours: 2,
                  activities: [{ type: "club_sport", hours: 3 }],
                  other_classes: [{ name: "BIO 101", credits: 4, class_time: 4 }],
                  reversed_at: null,
                },
              },
            ]
          : [],
      "POST /classes/c1/commitments/weekly-updates/c1-u1/reverse": () => {
        live = false;
        return { id: "c1-u1" };
      },
    });
    renderApp("/app/instructor/approvals", { token: "i1" });
    const table = await screen.findByRole("table", { name: /Weekly changes students made/ });
    expect(within(table).getByRole("columnheader", { name: "Elder care" })).toBeInTheDocument();
    expect(within(table).getByText("Club sport: 3 h")).toBeInTheDocument();
    expect(within(table).getByText(/BIO 101: 4 credits/)).toBeInTheDocument();

    await user.click(within(table).getByRole("button", { name: "Reverse Priya Nair's week 16" }));
    expect(server.calls.some((c) => c.key.endsWith("/reverse"))).toBe(false);
    await user.click(within(table).getByRole("button", { name: "Keep Priya Nair's week 16" }));
    expect(server.calls.some((c) => c.key.endsWith("/reverse"))).toBe(false);
    await waitFor(() => expect(within(table).getByRole("button", { name: "Reverse Priya Nair's week 16" })).toHaveFocus());

    await user.click(within(table).getByRole("button", { name: "Reverse Priya Nair's week 16" }));
    await user.click(within(table).getByRole("button", { name: "Yes, reverse Priya Nair's week 16" }));
    expect(await screen.findByText(/Reversed Priya Nair's week 16/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("heading", { level: 2, name: "Weekly changes" })).toHaveFocus());
  });

  it("writes the change log in plain words, from the payload the API really sends", async () => {
    // fixtures/change-log.json is a real response; backend/tests/test_commitments.py fails if it drifts.
    approvals({ "GET /classes/c1/commitments/change-log": () => realChangeLog });
    renderApp("/app/instructor/approvals", { token: "i1" });
    const table = await screen.findByRole("table", { name: /Every submission, decision/ });
    expect(within(table).getAllByText("Week 16").length).toBeGreaterThan(0);
    expect(within(table).getAllByText("Work: 10 h").length).toBeGreaterThan(0);
    expect(within(table).getAllByText("Child care: 6 h").length).toBeGreaterThan(0);
    expect(within(table).getAllByText("Elder care: 0 h").length).toBeGreaterThan(0);
    expect(within(table).getAllByText("Study, this class: 6 h").length).toBeGreaterThan(0);
    expect(within(table).getAllByText("Study, other classes: 30 h").length).toBeGreaterThan(0);
    expect(within(table).getAllByText("Counts from week 1").length).toBeGreaterThan(0);
    expect(within(table).getAllByText("Message: “Welcome.”").length).toBeGreaterThan(0);
    expect(within(table).getAllByText("Activities: Club sport: 2 h").length).toBeGreaterThan(0);
    expect(within(table).getAllByText(/Other classes: STAT 220 · Statistics: 4 credits, 4 h of class/).length).toBeGreaterThan(0);
    // No label built from a raw key, and no doubled "hours".
    expect(table).not.toHaveTextContent(/_|childcare|eldercare|hours|study this|study other|w16/i);
  });

  it("labels every key the API sends and falls back to readable words for an unknown one", () => {
    const keys = new Set<string>();
    for (const entry of realChangeLog) for (const v of [entry.old_values, entry.new_values]) Object.keys(v ?? {}).forEach((k) => keys.add(k));
    for (const key of keys) {
      const label = fieldLabel(key);
      expect(label, key).not.toMatch(/_|hours/i);
      expect(label, key).toMatch(/^[A-Z]/);
    }
    expect(fieldLabel("work_hours")).toBe("Work");
    expect(fieldLabel("night_shift_hours")).toBe("Night shift");
    expect(fieldLabel("travel_time")).toBe("Travel time");
    expect(valueLines({ night_shift_hours: 3 }, [])).toEqual(["Night shift: 3\u00a0h"]);
  });

  it("keeps a number and its unit together so the h never wraps alone", () => {
    expect(valueLines({ work_hours: 12 }, [])[0]).toBe("Work: 12\u00a0h");
  });

  it("is closed to a student", async () => {
    mockServer({});
    renderApp("/app/instructor/approvals", { token: "s01" });
    expect(await screen.findByRole("heading", { level: 1, name: "You do not have access to this page" })).toBeInTheDocument();
  });
});

describe("Class settings screen", () => {
  it("saves credits, class time, ratio and activity types, adding one without an id", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /classes": () => [{ id: "c1", name: "Statistics", instructor_id: "i1", term_id: "t1" }],
      "GET /classes/c1/commitments/settings": () => ({ ...READY, credits: null, class_time: null, ready: false }),
      "PATCH /classes/c1/commitments/settings": () => ({ ...READY, activity_types: [...TYPES, { id: "debate", label: "Debate", hidden: false }] }),
    });
    renderApp("/app/instructor/settings", { token: "i1" });
    await user.type(await screen.findByLabelText("Credits"), "4");
    await user.type(screen.getByLabelText("Class time, hours a week"), "3");
    await user.selectOptions(screen.getByLabelText("Study hours a week for each credit"), "3");
    await user.click(screen.getByLabelText("Hide Club sport"));
    await user.click(screen.getByRole("button", { name: "Add an activity type" }));
    await user.type(screen.getByLabelText("Activity type 4 name"), "Debate");
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    const body = server.calls.find((c) => c.key === "PATCH /classes/c1/commitments/settings")?.body as Record<string, unknown>;
    expect(body).toMatchObject({ credits: 4, class_time: 3, study_ratio: 3 });
    expect(body.activity_types).toEqual([
      { id: "club_sport", label: "Club sport", hidden: true },
      { id: "volunteering", label: "Volunteering", hidden: false },
      { id: "old_type", label: "Old type", hidden: true },
      { id: null, label: "Debate", hidden: false },
    ]);
  });

  function settingsServer(patch: Handler) {
    return mockServer({
      "GET /classes": () => [{ id: "c1", name: "Statistics", instructor_id: "i1", term_id: "t1" }],
      "GET /classes/c1/commitments/settings": () => READY,
      "PATCH /classes/c1/commitments/settings": patch,
    });
  }

  it("marks credits above 10 invalid with a plain message and does not send it", async () => {
    const user = userEvent.setup();
    const server = settingsServer(() => READY);
    renderApp("/app/instructor/settings", { token: "i1" });
    const credits = await screen.findByLabelText("Credits");
    await user.clear(credits);
    await user.type(credits, "11");
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText("Credits can be at most 10.")).toBeInTheDocument();
    expect(credits).toHaveAttribute("aria-invalid", "true");
    expect(credits).toHaveAccessibleDescription(/Credits can be at most 10/);
    expect(server.calls.some((c) => c.key.startsWith("PATCH"))).toBe(false);
    await waitFor(() => expect(credits).toHaveFocus());
  });

  it("moves focus to the first invalid field after the API refuses, and to the summary for a blank type name", async () => {
    const user = userEvent.setup();
    settingsServer(
      () => new Response(JSON.stringify({ message: "x", errors: [{ field: "credits", message: "Credits can be at most 10." }] }), { status: 422 }),
    );
    renderApp("/app/instructor/settings", { token: "i1" });
    const credits = await screen.findByLabelText("Credits");
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    await screen.findByText("Credits can be at most 10.");
    await waitFor(() => expect(credits).toHaveFocus());
    await user.click(screen.getByRole("button", { name: "Add an activity type" }));
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    const blank = screen.getByLabelText("Activity type 4 name");
    await waitFor(() => expect(blank).toHaveFocus());
    expect(blank).toHaveAttribute("aria-invalid", "true");
  });

  it("shows an API 422 next to its field, never as a raw payload", async () => {
    const user = userEvent.setup();
    settingsServer(
      () =>
        new Response(
          JSON.stringify({ message: "Credits can be at most 10.", errors: [{ field: "credits", message: "Credits can be at most 10." }] }),
          { status: 422 },
        ),
    );
    renderApp("/app/instructor/settings", { token: "i1" });
    const credits = await screen.findByLabelText("Credits");
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText("Credits can be at most 10.")).toBeInTheDocument();
    expect(credits).toHaveAttribute("aria-invalid", "true");
    expect(document.body).not.toHaveTextContent(/loc|less_than_equal|\{'/);
  });
});
