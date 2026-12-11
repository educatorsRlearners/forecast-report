import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LEVEL_LEGEND } from "../components/LevelChip";
import { assertNoBannedWords } from "../wording/bannedWords";
import { axeViolations, headingOrderViolations } from "./axe";
import { LEGEND_LINK, expectLegend, expectNotTabbedTo, json, mockApi, renderApp } from "./harness";

const LEVEL = { key: "support_recommended", label: "Support recommended", code: "-" };
const factor = (key: string, label: string, opposite: string, band: string, value: number | null, unit: string, recent: { week: number; value: number | null }[]) => ({
  key, label, opposite, band, bandLabel: band.replace("_", " "), code: band === "needs_support" ? "-" : "+", value, unit,
  baseline: `${label}: ${band.replace("_", " ")} · 7 of 24 students`, recent,
});
const note = (id: string, extra = {}) => ({
  id, authorId: "i1", authorName: "Demo instructor", authorRole: "instructor", body: `Body ${id}`, goalAgreed: null, goalMetAt: null,
  createdAt: "2025-11-03T11:20:00Z", ...extra,
});
const REPORT = {
  classId: "c1", studentId: "s04", displayName: "Dara Whitfield", week: 11, level: LEVEL,
  focusArea: { key: "work_submitted", label: "Work handed in", goal: "Hand in the next 10 homework tasks to move work handed in toward 80%." },
  focusText: "Work handed in", moveUp: "Attendance back to 70% would move this to Check-in could help",
  forecast: { state: "available", label: "60-69 likely", message: null, caption: "x" },
  factors: [
    factor("work_submitted", "Work handed in", "missed assignments", "needs_support", 70.9, "%", [{ week: 10, value: 70 }, { week: 11, value: 70.9 }]),
    factor("manageable_workload", "Manageable workload", "heavy week", "not_reported", null, "hours", [{ week: 11, value: null }]),
  ],
  legend: [{ key: "work_submitted", label: "Work handed in", text: "The share of set homework handed in, term to date." }],
  context: { reported: false, schedule: { credits: 15, courses: [{ name: "PHYS 204 · Mechanics", credits: 3 }, { name: "MATH 201 · Calculus II", credits: 4 }] }, totalHours: null, categories: [], activities: [], otherClasses: [], studyPlan: null, messages: [] },
  history: [{ week: 10, level: LEVEL, focusArea: "Work handed in" }, { week: 11, level: LEVEL, focusArea: null }],
  notes: [] as unknown[],
  referrals: [],
};

function api(over: { notes?: unknown[]; referrals?: unknown[]; report?: () => Response | Promise<Response>; post?: (body: Record<string, string>) => Response; patch?: () => Response } = {}) {
  return mockApi(undefined, async (url, init) => {
    if (url.pathname === "/classes/c1/students/s04/support") return over.report?.() ?? json({ ...REPORT, notes: over.notes ?? [] });
    if (url.pathname === "/classes/c1/resources") return json([]);
    if (url.pathname === "/classes/c1/students/s04/referrals") return json(over.referrals ?? []);
    if (url.pathname === "/classes/c1/settings") return json({ show_focus: false });
    if (url.pathname === "/classes/c1/students/s04/notes" && init?.method === "POST")
      return over.post?.(JSON.parse(String(init.body))) ?? json(note("n3", JSON.parse(String(init.body))), 201);
    if (url.pathname.startsWith("/classes/c1/students/s04/notes/") && init?.method === "PATCH")
      return over.patch?.() ?? json(note("n3", { goalAgreed: "Hand in 2 tasks", goalMetAt: "2025-12-01T10:00:00Z" }));
    return undefined;
  });
}
const URL_ = "/app/instructor/students/s04/support?class=c1&week=11&back=%2Fapp%2Finstructor%2Fdigest%3Fweek%3D11";
afterEach(() => vi.unstubAllGlobals());

/** Open Add a note and wait for its opening focus to land on the note field. The dialog moves
 * focus one animation frame after it opens, so a click made before then loses focus to it. */
async function openNoteDialog(user: UserEvent) {
  await user.click(await screen.findByRole("button", { name: "Add a note" }));
  const dialog = await screen.findByRole("dialog", { name: "Add a note" });
  const body = within(dialog).getByLabelText("What was discussed and what support was offered");
  await waitFor(() => expect(body).toHaveFocus());
  return { dialog, body, goal: within(dialog).getByLabelText("Goal agreed (optional)") };
}

describe("support report", () => {
  it("shows the sections in order with text for every colour, and passes axe", async () => {
    api({ notes: [note("n2")] });
    renderApp(URL_, { token: "i1" });
    await screen.findByRole("heading", { level: 1, name: "Support report: Dara Whitfield" });
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["Summary, week 11", "Factors", "Context", "History", "Notes", "Referrals", "Support levels"]);
    expect(screen.getByText("Focus area: Work handed in")).toBeVisible();
    expect(screen.getByText(/Attendance back to 70% would move this/)).toBeVisible();
    const table = screen.getByRole("table", { name: /Factors for Dara/ });
    expect(within(table).getByText("(missed assignments)")).toBeVisible();
    expect(within(table).getByText(/Needs support/)).toBeVisible();
    expect(within(table).getByText("Work handed in: needs support · 7 of 24 students")).toBeVisible();
    expect(within(table).getByText("Week 11: no entry")).toBeVisible();
    expect(screen.getByText(/Weekly hours: not reported/)).toBeVisible();
    expect(screen.getByText(/Schedule: 15 credits this term \(PHYS 204 · Mechanics, 3; MATH 201 · Calculus II, 4\)/)).toBeVisible();
    expect(await screen.findByText("No referrals yet")).toBeVisible();
    expect(screen.getByText(/rules applied to this class's data, not a prediction about the student/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute("href", "/app/instructor/digest?week=11");
    assertNoBannedWords(document.body.textContent ?? "");
    expect(await axeViolations()).toEqual([]);
  });

  it("states empty notes, load failure with retry, and 403", async () => {
    api();
    renderApp(URL_, { token: "i1" });
    expect(await screen.findByText("No notes yet.")).toBeVisible();
    vi.unstubAllGlobals();
    api({ report: () => json({ message: "boom" }, 500) });
    renderApp(URL_, { token: "i1" });
    expect(await screen.findByText("The support report could not be loaded.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
    vi.unstubAllGlobals();
    api({ report: () => json({ message: "Instructor only." }, 403) });
    renderApp(URL_, { token: "i1" });
    expect(await screen.findByText("This page is for instructors.")).toBeVisible();
  });

  it("adds a note with a goal, counts the goal, and moves focus to the new note", async () => {
    const user = userEvent.setup();
    const fetchMock = api({ notes: [note("n2")] });
    renderApp(URL_, { token: "i1" });
    const { dialog, body, goal } = await openNoteDialog(user);
    expect(await axeViolations()).toEqual([]);
    await user.type(body, "Talked");
    await user.type(goal, "Hand in 2 tasks");
    expect(within(dialog).getByText("15 of 140 characters")).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(2));
    const heading = screen.getAllByRole("heading", { level: 3 })[0];
    expect(heading.id).toBe("note-n3-heading");
    await waitFor(() => expect(document.activeElement).toBe(heading));
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ body: "Talked", goalAgreed: "Hand in 2 tasks" });
  });

  it("shows an empty-note error beside the field and focuses it, and a server error", async () => {
    const user = userEvent.setup();
    api({ post: () => json({ message: "Goal agreed can have at most 140 characters.", errors: [{ field: "goalAgreed", message: "Goal agreed can have at most 140 characters." }] }, 422) });
    renderApp(URL_, { token: "i1" });
    const { dialog, body, goal } = await openNoteDialog(user);
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Write what was discussed before you save.")).toBeVisible();
    expect(body).toHaveFocus();
    await user.type(body, "x");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Goal agreed can have at most 140 characters.")).toBeVisible();
    expect(goal).toHaveFocus();
  });

  it("puts a unit on every value in the last six weeks, and 0 is a value, not a gap", async () => {
    const factors = [
      ...REPORT.factors,
      factor("attendance", "Attendance", "missed classes", "needs_support", 0, "%", [{ week: 10, value: 0 }, { week: 11, value: null }]),
      factor("on_time", "On time", "late work", "on_track", 3, "tasks on time", [{ week: 10, value: 3 }, { week: 11, value: 0 }]),
    ];
    api({ report: () => json({ ...REPORT, factors }) });
    renderApp(URL_, { token: "i1" });
    const table = await screen.findByRole("table", { name: /Factors for Dara/ });
    expect(within(table).getByText("Week 10: 70%; Week 11: 70.9%")).toBeVisible();
    expect(within(table).getByText("Week 11: no entry")).toBeVisible();
    expect(within(table).getByText("Week 10: 0%; Week 11: no entry")).toBeVisible();
    expect(within(table).getByText("Week 10: 3 tasks on time; Week 11: 0 tasks on time")).toBeVisible();
    // The Value column reads as before.
    expect(within(table).getByRole("row", { name: /^Work handed in/ })).toHaveTextContent("70.9%");
    expect(within(table).getByRole("row", { name: /^Attendance/ })).toHaveTextContent("0%");
    expect(within(table).getByRole("row", { name: /^On time/ })).toHaveTextContent("3 tasks on time");
    expect(within(table).getByRole("row", { name: /^Manageable workload/ })).toHaveTextContent("Not reported");
  });

  it("uses a singular unit for a count of exactly 1, and keeps 0, 2 and percentages as they are", async () => {
    const factors = [
      factor("attendance", "Attendance", "missed classes", "needs_support", 1, "%", [{ week: 10, value: 1 }, { week: 11, value: 0 }]),
      factor("streak", "Streak", "gaps", "on_track", 1, "weeks", [{ week: 9, value: 0 }, { week: 10, value: 1 }, { week: 11, value: 2 }]),
      factor("on_time", "On time", "late work", "on_track", 1, "tasks on time", [{ week: 10, value: 1 }, { week: 11, value: 0 }]),
    ];
    api({ report: () => json({ ...REPORT, factors }) });
    renderApp(URL_, { token: "i1" });
    const table = await screen.findByRole("table", { name: /Factors for Dara/ });
    expect(within(table).getByText("Week 9: 0 weeks; Week 10: 1 week; Week 11: 2 weeks")).toBeVisible();
    expect(within(table).getByText("Week 10: 1 task on time; Week 11: 0 tasks on time")).toBeVisible();
    expect(within(table).getByText("Week 10: 1%; Week 11: 0%")).toBeVisible();
    expect(within(table).getByRole("row", { name: /^Streak/ })).toHaveTextContent(/1 week(?!s)/);
    expect(within(table).getByRole("row", { name: /^On time/ })).toHaveTextContent(/1 task on time/);
    expect(within(table).getByRole("row", { name: /^Attendance/ })).toHaveTextContent("1%");
  });

  it("opens the note dialog with focus on the first field, every time", async () => {
    const user = userEvent.setup();
    api();
    renderApp(URL_, { token: "i1" });
    for (let i = 0; i < 2; i++) {
      const { dialog, body } = await openNoteDialog(user);
      expect(body).toHaveFocus();
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }
  });

  // Closing without saving discards the draft and old errors (#218).
  const closeBy: [string, (user: UserEvent, dialog: HTMLElement) => Promise<void>][] = [
    ["Cancel", (user, dialog) => user.click(within(dialog).getByRole("button", { name: "Cancel" }))],
    ["Escape", (user) => user.keyboard("{Escape}")],
    ["a backdrop click", async (user) => {
      const backdrop = document.querySelector(".dialog-backdrop") as HTMLElement;
      await user.pointer([{ target: backdrop, keys: "[MouseLeft>]" }, { target: backdrop, keys: "[/MouseLeft]" }]);
    }],
  ];

  it.each(closeBy)("discards the typed draft on %s", async (_name, close) => {
    const user = userEvent.setup();
    api();
    renderApp(URL_, { token: "i1" });
    const opened = await openNoteDialog(user);
    await user.type(opened.body, "Talked about deadlines");
    await user.type(opened.goal, "Hand in 2 tasks");
    expect(within(opened.dialog).getByText("15 of 140 characters")).toBeVisible();
    await close(user, opened.dialog);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "Add a note" })).toHaveFocus());

    const { dialog, body, goal } = await openNoteDialog(user);
    expect(body).toHaveValue("");
    expect(goal).toHaveValue("");
    expect(within(dialog).getByText("0 of 140 characters")).toBeVisible();
  });

  it.each(closeBy)("clears old validation errors on %s, until Save is pressed again", async (_name, close) => {
    const user = userEvent.setup();
    api();
    renderApp(URL_, { token: "i1" });
    const opened = await openNoteDialog(user);
    await user.click(opened.goal);
    await user.paste("g".repeat(141));
    await user.click(within(opened.dialog).getByRole("button", { name: "Save" }));
    expect(await within(opened.dialog).findByText("Write what was discussed before you save.")).toBeVisible();
    await close(user, opened.dialog);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const { dialog, body, goal } = await openNoteDialog(user);
    expect(within(dialog).queryByRole("alert")).toBeNull();
    expect(body).not.toHaveAttribute("aria-invalid");
    expect(goal).not.toHaveAttribute("aria-invalid");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Write what was discussed before you save.")).toBeVisible();
    expect(within(dialog).queryByText("The goal can have at most 140 characters.")).toBeNull();
  });

  it("opens an empty form after a successful save", async () => {
    const user = userEvent.setup();
    api();
    renderApp(URL_, { token: "i1" });
    const opened = await openNoteDialog(user);
    await user.type(opened.body, "Talked");
    await user.click(within(opened.dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const { dialog, body, goal } = await openNoteDialog(user);
    expect(body).toHaveValue("");
    expect(goal).toHaveValue("");
    expect(within(dialog).queryByRole("alert")).toBeNull();
  });

  // The opening focus waits a frame; a control focused before that frame keeps focus (#208).
  const nextFrame = () => new Promise(requestAnimationFrame);
  /** Focus and click Add a note synchronously, as a real click does, so the opening frame has not fired yet. */
  async function openBeforeFrame() {
    const opener = await screen.findByRole("button", { name: "Add a note" });
    opener.focus();
    fireEvent.click(opener);
    return { opener, dialog: screen.getByRole("dialog", { name: "Add a note" }) };
  }

  it.each([
    ["Goal", (dialog: HTMLElement) => within(dialog).getByLabelText("Goal agreed (optional)")],
    ["Cancel", (dialog: HTMLElement) => within(dialog).getByRole("button", { name: "Cancel" })],
  ])("keeps focus on %s when it is focused before the opening frame", async (_name, pick) => {
    api();
    renderApp(URL_, { token: "i1" });
    const { dialog } = await openBeforeFrame();
    const target = pick(dialog);
    target.focus();
    await nextFrame();
    expect(target).toHaveFocus();
  });

  it("closes cleanly on Escape before the opening frame, and focuses the note field on reopen", async () => {
    const user = userEvent.setup();
    api();
    renderApp(URL_, { token: "i1" });
    const { opener, dialog } = await openBeforeFrame();
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await nextFrame();
    expect(opener).toHaveFocus();
    const { body } = await openNoteDialog(user);
    expect(body).toHaveFocus();
  });

  it("shows both note errors at once and focuses the first", async () => {
    const user = userEvent.setup();
    const fetchMock = api();
    renderApp(URL_, { token: "i1" });
    const { dialog, body, goal } = await openNoteDialog(user);
    await user.click(goal);
    await user.paste("g".repeat(141));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Write what was discussed before you save.")).toBeVisible();
    expect(within(dialog).getByText("The goal can have at most 140 characters.")).toBeVisible();
    expect(body).toHaveFocus();
    expect(body).toHaveAttribute("aria-invalid", "true");
    expect(body).toHaveAccessibleDescription("Write what was discussed before you save.");
    expect(goal).toHaveAttribute("aria-invalid", "true");
    expect(goal).toHaveAccessibleDescription(/^The goal can have at most 140 characters\./);
    expect(await axeViolations()).toEqual([]);

    // Fixing both fields clears both messages and saves the note.
    await user.type(body, "Talked");
    await user.clear(goal);
    await user.type(goal, "Hand in 2 tasks");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(JSON.parse(String(fetchMock.mock.calls.find(([, init]) => init?.method === "POST")?.[1]?.body))).toEqual({ body: "Talked", goalAgreed: "Hand in 2 tasks" });
  });

  it("with a valid note and a long goal, shows only the goal message and focuses the goal", async () => {
    const user = userEvent.setup();
    const fetchMock = api();
    renderApp(URL_, { token: "i1" });
    const { dialog, body, goal } = await openNoteDialog(user);
    await user.type(body, "Talked");
    await user.click(goal);
    await user.paste("g".repeat(141));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("The goal can have at most 140 characters.")).toBeVisible();
    expect(within(dialog).queryByText("Write what was discussed before you save.")).toBeNull();
    expect(goal).toHaveFocus();
    expect(goal).toHaveAttribute("aria-invalid", "true");
    expect(body).not.toHaveAttribute("aria-invalid");
    expect(body).not.toHaveAttribute("aria-describedby");
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
    expect(await axeViolations()).toEqual([]);
  });

  it("shows a server refusal that names no field under the note and focuses the note", async () => {
    const user = userEvent.setup();
    api({ post: () => json({ message: "The note could not be saved for this student." }, 422) });
    renderApp(URL_, { token: "i1" });
    const { dialog, body, goal } = await openNoteDialog(user);
    await user.type(body, "Talked");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("The note could not be saved for this student.")).toBeVisible();
    expect(body).toHaveFocus();
    expect(body).toHaveAccessibleDescription("The note could not be saved for this student.");
    expect(goal).not.toHaveAttribute("aria-invalid");
    expect(await axeViolations()).toEqual([]);
  });

  it("keeps heading levels in order with a referral listed", async () => {
    const resource = { id: "c1-r-tutoring", name: "Free tutoring centre", category: "Academic support", description: "Help.", location: "", link: "", hours: "", contact: "", cost: "", audience: "" };
    api({ notes: [note("n2")], referrals: [{ id: "r1", class_id: "c1", student_id: "s04", resource, message: "Try it", created_at: "2026-02-02T09:00:00Z" }] });
    renderApp(URL_, { token: "i1" });
    const list = await screen.findByRole("list", { name: "Referrals so far" });
    expect(within(list).getByRole("heading", { level: 3, name: "Free tutoring centre" })).toBeVisible();
    expect(await headingOrderViolations()).toEqual([]);
  });

  it("marks a goal met for the author only", async () => {
    const user = userEvent.setup();
    api({ notes: [note("n3", { goalAgreed: "Hand in 2 tasks" }), note("n4", { authorName: "Instructor", goalAgreed: "Other goal" })] });
    renderApp(URL_, { token: "i1" });
    await screen.findByText("Goal agreed: Hand in 2 tasks");
    expect(screen.getAllByRole("button", { name: "Mark goal met" })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Mark goal met" }));
    expect(await screen.findByText("Goal met on 2025-12-01")).toBeVisible();
    await waitFor(() => expect(document.activeElement).toBe(screen.getAllByRole("heading", { level: 3 })[0]));
  });

  it("is reached from a class view row", async () => {
    const user = userEvent.setup();
    mockApi(undefined, (url) => {
      if (url.pathname === "/classes/c1/students") {
        return json({ classId: "c1", week: 11, students: [{ studentId: "s04", displayName: "Dara Whitfield", score: 75.1, scoreRange: { label: "70-79", lower: 70, upper: 79 }, movement: null,
          forecast: { state: "unavailable", label: null, message: "x", caption: null }, level: LEVEL, focusArea: null, workload: { hours: null, band: "not_reported" }, approval: "none" }] });
      }
      if (url.pathname === "/classes/c1/students/s04/support") return json(REPORT);
      return undefined;
    });
    renderApp("/app/instructor/class?class=c1&week=11", { token: "i1" });
    await user.click(await screen.findByRole("link", { name: "Dara Whitfield" }));
    await screen.findByRole("heading", { level: 1, name: "Support report: Dara Whitfield" });
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute("href", "/app/instructor/class?class=c1&week=11");
  });

  it("sends a student home", async () => {
    api();
    renderApp(URL_, { token: "s01" });
    await screen.findByRole("heading", { level: 1, name: "My progress" });
  });

  it("shows no tooltip on the Factors band chips, which stay out of the tab order, and has no Weekly hours legend", async () => {
    const user = userEvent.setup();
    api();
    renderApp(URL_, { token: "i1" });
    const table = await screen.findByRole("table", { name: /Factors for Dara/ });
    const chips = Array.from(table.querySelectorAll<HTMLElement>(".level-chip"));
    expect(chips.map((c) => `${c.className}: ${c.textContent}`)).toEqual([
      "tag level-chip level-support_recommended: Needs support (-)",
      "tag level-chip level-none: Not reported (n/a)",
    ]);
    for (const chip of chips) expect(chip).not.toHaveAttribute("tabindex");
    await user.hover(chips[0]);
    await new Promise((r) => setTimeout(r, 500));
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(chips[0]).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByRole("heading", { name: "Weekly hours" })).toBeNull();
  });

  describe("legend link", () => {
    it("sits after the Support level line, with the legend after referrals and before the caption", async () => {
      api();
      renderApp(URL_, { token: "i1" });
      await screen.findByText("No referrals yet");
      expectLegend(true);
      const link = screen.getByRole("link", { name: LEGEND_LINK });
      expect(screen.getByText(/^Support level:/).nextElementSibling).toBe(link.parentElement);
      expect(link.parentElement?.tagName).toBe("P");
      const legend = screen.getByRole("region", { name: "Support levels" });
      const referrals = screen.getByRole("heading", { level: 2, name: "Referrals" }).closest("section") as HTMLElement;
      expect(referrals.nextElementSibling).toBe(legend);
      expect(legend.nextElementSibling).toHaveTextContent(/not a prediction about the student/);
    });

    it("orders the header chip then the link, and focuses the heading on Enter without touching the URL", async () => {
      const user = userEvent.setup();
      api();
      renderApp(URL_, { token: "i1" });
      await screen.findByText("No referrals yet");
      const chip = screen.getByText(/^Support level:/).querySelector(".level-chip") as HTMLElement;
      chip.focus();
      expect(await screen.findByRole("tooltip")).toHaveTextContent(LEVEL_LEGEND[2].text);
      await user.tab();
      expect(screen.getByRole("link", { name: LEGEND_LINK })).toHaveFocus();
      const before = { href: window.location.href, length: window.history.length };
      await user.keyboard("{Enter}");
      expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "Support levels" }));
      expect(window.location.href).toBe(before.href);
      expect(window.history.length).toBe(before.length);
      await user.tab();
      expect(document.getElementById("main")?.contains(document.activeElement)).toBe(false);
    });

    it("keeps History chips and the legend heading out of the tab order", async () => {
      const user = userEvent.setup();
      api();
      renderApp(URL_, { token: "i1" });
      await screen.findByText("No referrals yet");
      const history = screen.getByRole("table", { name: /week by week/ });
      const chip = within(history).getAllByText("Support recommended")[0].closest(".level-chip") as HTMLElement;
      expect(chip).not.toHaveAttribute("tabindex");
      await user.hover(chip);
      expect(await screen.findByRole("tooltip")).toHaveTextContent(LEVEL_LEGEND[2].text);
      const heading = screen.getByRole("heading", { level: 2, name: "Support levels" });
      expect(heading).toHaveAttribute("tabindex", "-1");
      await expectNotTabbedTo(user, heading);
    });

    it("shows for a null level", async () => {
      api({ report: () => json({ ...REPORT, level: null, notes: [] }) });
      renderApp(URL_, { token: "i1" });
      expect(await screen.findByText("No level")).toBeVisible();
      expectLegend(true);
    });

    it.each([
      ["loading", () => new Promise<Response>(() => {}), async () => expect(await screen.findByRole("status")).toHaveTextContent("Loading")],
      ["a load error", () => json({ message: "boom" }, 500), () => screen.findByText("The support report could not be loaded.")],
      ["the 403 state", () => json({ message: "Instructor only." }, 403), () => screen.findByText("This page is for instructors.")],
    ] as const)("is absent on %s", async (_, report, ready) => {
      api({ report });
      renderApp(URL_, { token: "i1" });
      await screen.findByRole("heading", { level: 1, name: "Support report" });
      await ready();
      expectLegend(false);
    });
  });
});
