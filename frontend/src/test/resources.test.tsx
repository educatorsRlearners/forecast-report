import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FocusToggle } from "../components/FocusToggle";
import { ReferralPanel } from "../components/ReferralPanel";
import { assertNoBannedWords } from "../wording/bannedWords";
import { axeViolations, headingOrderViolations } from "./axe";
import { json, mockApi, renderApp } from "./harness";

/** The picker's error sits before its first checkbox, where a failed Send puts focus. */
function expectBeforeFirstCheckbox(error: HTMLElement) {
  const first = screen.getAllByRole("checkbox")[0];
  expect(error.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(error.closest("fieldset")).toBe(screen.getByRole("group", { name: "Resources to suggest" }));
}

const res = (id: string, name: string, category: string, over: Record<string, string> = {}) => ({
  id, name, category, description: `${name} helps with study.`, location: "Room 1", link: "", hours: "Mon to Fri", contact: `${id}@campus.example`,
  cost: "Free", audience: "All students", ...over,
});
const TUTOR = res("c1-r-tutoring", "Free tutoring centre", "Academic support");
const LIBRARY = res("c1-r-library", "Library and research help", "Campus services");
const CARE = res("c1-r-campus_childcare", "Campus childcare centre", "Family and care");

const RESOURCES = {
  directory: [TUTOR, LIBRARY, CARE],
  suggestedForYou: [{ heading: "Resources for students with caring responsibilities", resources: [CARE] }],
  suggestedByInstructor: [{ ...LIBRARY, message: "Try the research desk", referredAt: "2026-02-01T10:00:00Z" }],
};

afterEach(() => vi.unstubAllGlobals());

function pageText(): string {
  return `${document.body.textContent ?? ""} ${document.title}`;
}

describe("student Resources screen", () => {
  const api = (body: unknown = RESOURCES, status = 200) => mockApi(undefined, (url) => (url.pathname === "/me/resources" ? json(body, status) : undefined));

  it("shows instructor suggestions first, then suggestions for you, then the directory, with no factor wording", async () => {
    api();
    renderApp("/app/student/resources", { token: "s01" });
    await screen.findByRole("heading", { level: 1, name: "Resources" });
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["Suggested by your instructor", "Suggested for you", "Resource directory"]);
    expect(screen.getByText("Message from your instructor: Try the research desk")).toBeVisible();
    // A card directly under an h2 is an h3, so heading levels never skip.
    expect(screen.getByRole("heading", { level: 3, name: "Library and research help" })).toBeVisible();
    // Only the instructor's suggestions are open; the rest wait behind a toggle.
    expect(screen.getByRole("heading", { level: 3, name: "Academic support" })).not.toBeVisible();
    await userEvent.click(screen.getByText("Suggested for you"));
    await userEvent.click(screen.getByText("Resource directory"));
    expect(screen.getByRole("heading", { level: 3, name: "Resources for students with caring responsibilities" })).toBeVisible();
    expect(screen.getByRole("heading", { level: 3, name: "Academic support" })).toBeVisible();
    const text = pageText().toLowerCase();
    for (const word of ["steady progress", "work handed in", "attendance", "participation", "needs support", "could help", "on track"]) {
      expect(text).not.toContain(word);
    }
    assertNoBannedWords(pageText());
    expect(await axeViolations()).toEqual([]);
    expect(await headingOrderViolations()).toEqual([]);
  });

  it("searches by name and description and says when nothing matches", async () => {
    const user = userEvent.setup();
    api();
    renderApp("/app/student/resources", { token: "s01" });
    await screen.findByRole("heading", { level: 1, name: "Resources" });
    await user.click(screen.getByText("Resource directory"));
    const search = await screen.findByLabelText("Search resources");
    await user.type(search, "tutoring");
    const directory = screen.getByRole("heading", { level: 2, name: "Resource directory" }).closest("section") as HTMLElement;
    expect(within(directory).getByText("Free tutoring centre")).toBeVisible();
    expect(within(directory).queryByText("Library and research help")).toBeNull();
    await user.clear(search);
    await user.type(search, "zzz");
    expect(screen.getByText("No resources match your search.")).toBeVisible();
  });

  it("shows plain sentences for empty lists", async () => {
    api({ directory: [], suggestedForYou: [], suggestedByInstructor: [] });
    renderApp("/app/student/resources", { token: "s01" });
    await screen.findByText("Your instructor has not suggested anything yet.");
    await userEvent.click(screen.getByText("Suggested for you"));
    await userEvent.click(screen.getByText("Resource directory"));
    expect(screen.getByText(/no suggestions for you right now/)).toBeVisible();
    expect(screen.getByText("There are no resources listed yet.")).toBeVisible();
    expect(await axeViolations()).toEqual([]);
  });

  it("shows an error with a retry", async () => {
    const user = userEvent.setup();
    let fail = true;
    mockApi(undefined, (url) => (url.pathname === "/me/resources" ? (fail ? json({ message: "x" }, 500) : json(RESOURCES)) : undefined));
    renderApp("/app/student/resources", { token: "s01" });
    await screen.findByRole("alert");
    expect(await axeViolations()).toEqual([]);
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("heading", { level: 2, name: "Resource directory" });
  });

  it("sends an instructor to their own home and shows the 403 screen on a refusal", async () => {
    api();
    renderApp("/app/student/resources", { token: "i1" });
    await screen.findByRole("heading", { level: 1, name: "You do not have access to this page" });
  });
});

describe("student My focus screen", () => {
  const OFF = "Your instructor will share this after you've had a chance to talk.";
  const focusApi = (body: unknown, acks: string[] = []) =>
    mockApi(undefined, (url) => {
      if (url.pathname === "/me/focus") return json(body);
      if (url.pathname === "/me/focus/acknowledge") {
        acks.push(url.searchParams.get("factor") ?? "");
        return new Response(null, { status: 204 });
      }
      return undefined;
    });

  it("off: shows exactly one sentence", async () => {
    focusApi({ enabled: false });
    renderApp("/app/student/focus", { token: "s01" });
    await screen.findByText(OFF);
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(await axeViolations()).toEqual([]);
  });

  it("on: strengths first, then the focus area and goal", async () => {
    focusApi({ enabled: true, strengths: ["Attendance", "Participation"], focus: { label: "Work handed in", goal: "Hand in the next 5 homework tasks to reach 80%." } });
    renderApp("/app/student/focus", { token: "s01" });
    await screen.findByRole("heading", { level: 2, name: "Your strengths" });
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Your strengths", "Your focus"]);
    expect(screen.getByText("Goal: Hand in the next 5 homework tasks to reach 80%.")).toBeVisible();
    assertNoBannedWords(pageText());
    expect(pageText().toLowerCase()).not.toMatch(/priority support|support recommended|check-in/);
    expect(await axeViolations()).toEqual([]);
  });

  it("on with nothing to focus on: says so", async () => {
    focusApi({ enabled: true, strengths: ["Attendance"] });
    renderApp("/app/student/focus", { token: "s01" });
    await screen.findByText("No focus area: all on track");
  });

  it("acknowledges a goal-met message once it is on screen", async () => {
    const acks: string[] = [];
    focusApi({ enabled: true, strengths: [], goalMetAcknowledgement: { factor: "attendance", text: "Goal met: attendance is back above 70%." } }, acks);
    renderApp("/app/student/focus", { token: "s01" });
    await screen.findByText("Goal met: attendance is back above 70%.");
    await waitFor(() => expect(acks).toEqual(["attendance"]));
  });

  it("shows an error with a retry", async () => {
    mockApi(undefined, (url) => (url.pathname === "/me/focus" ? json({ message: "x" }, 500) : undefined));
    renderApp("/app/student/focus", { token: "s01" });
    await screen.findByRole("alert");
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
  });
});

function renderComponent(ui: React.ReactElement) {
  return render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
}

describe("referral panel (instructor)", () => {
  function referralApi(opts: { referrals?: unknown[]; post?: (body: Record<string, unknown>) => Response | Promise<Response> } = {}) {
    let list = opts.referrals ?? [];
    const posts: Record<string, unknown>[] = [];
    mockApi(undefined, (url, init) => {
      if (url.pathname === "/classes/c1/resources") return json([TUTOR, LIBRARY, CARE]);
      if (url.pathname === "/classes/c1/students/s03/referrals") {
        if (init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          posts.push(body);
          if (opts.post) return opts.post(body);
          list = [{ id: "r1", class_id: "c1", student_id: "s03", resource: TUTOR, message: body.message, created_at: "2026-02-02T09:00:00Z" }, ...list];
          return json(list.slice(0, 1), 201);
        }
        return json(list);
      }
      return undefined;
    });
    return posts;
  }

  it("lists the picker by category, shows an empty list, sends a referral and announces it", async () => {
    const user = userEvent.setup();
    const posts = referralApi();
    renderComponent(<ReferralPanel classId="c1" studentId="s03" />);
    await screen.findByText("No referrals yet");
    expect(screen.getByRole("group", { name: "Academic support" })).toBeVisible();
    expect(screen.getByRole("group", { name: "Family and care" })).toBeVisible();
    expect(screen.getByText("0 of 500 characters")).toBeVisible();
    await user.click(screen.getByRole("checkbox", { name: "Free tutoring centre" }));
    await user.type(screen.getByLabelText("Message to the student (optional)"), "Try this");
    expect(screen.getByText("8 of 500 characters")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("Referral sent: 1 resource.");
    expect(posts).toEqual([{ resource_ids: ["c1-r-tutoring"], message: "Try this" }]);
    expect(await screen.findByText("Message: Try this")).toBeVisible();
    expect(document.activeElement).toBe(screen.getByText("Referral sent: 1 resource."));
    expect(screen.queryByText("No referrals yet")).toBeNull();
    expect(screen.getByLabelText("Message to the student (optional)")).toHaveValue("");
    expect(await axeViolations()).toEqual([]);
  });

  it("needs at least one resource and no more than 500 characters", async () => {
    const user = userEvent.setup();
    const posts = referralApi();
    renderComponent(<ReferralPanel classId="c1" studentId="s03" />);
    await screen.findByText("No referrals yet");
    await user.click(screen.getByRole("button", { name: "Send" }));
    const error = await screen.findByText("Choose at least one resource.");
    expect(error).toBeVisible();
    expectBeforeFirstCheckbox(error);
    // A failed Send moves focus to the first invalid field.
    expect(screen.getByRole("checkbox", { name: "Free tutoring centre" })).toHaveFocus();
    expect(await axeViolations()).toEqual([]);
    await user.click(screen.getByRole("checkbox", { name: "Free tutoring centre" }));
    await user.click(screen.getByLabelText("Message to the student (optional)"));
    await user.paste("x".repeat(501));
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("The message can be at most 500 characters.")).toBeVisible();
    expect(screen.getByLabelText("Message to the student (optional)")).toHaveFocus();
    expect(posts).toEqual([]);
    expect(await axeViolations()).toEqual([]);
  });

  it("with no resource and a long message, shows both messages and focuses the first checkbox", async () => {
    const user = userEvent.setup();
    const posts = referralApi();
    renderComponent(<ReferralPanel classId="c1" studentId="s03" />);
    await screen.findByText("No referrals yet");
    await user.click(screen.getByLabelText("Message to the student (optional)"));
    await user.paste("x".repeat(501));
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Choose at least one resource.")).toBeVisible();
    expect(screen.getByText("The message can be at most 500 characters.")).toBeVisible();
    expect(screen.getByRole("checkbox", { name: "Free tutoring centre" })).toHaveFocus();
    expect(posts).toEqual([]);
    expect(await axeViolations()).toEqual([]);
  });

  it("shows a server refusal about the message under the message box and focuses it", async () => {
    const user = userEvent.setup();
    const posts = referralApi({ post: () => json({ detail: "The message can be at most 500 characters." }, 422) });
    renderComponent(<ReferralPanel classId="c1" studentId="s03" />);
    await screen.findByText("No referrals yet");
    await user.click(screen.getByRole("checkbox", { name: "Free tutoring centre" }));
    await user.click(screen.getByRole("button", { name: "Send" }));
    const box = screen.getByLabelText("Message to the student (optional)");
    expect(await screen.findByText("The message can be at most 500 characters.")).toBeVisible();
    await waitFor(() => expect(box).toHaveFocus());
    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(box).toHaveAccessibleDescription(/The message can be at most 500 characters\./);
    expect(posts).toHaveLength(1);
    expect(await axeViolations()).toEqual([]);
  });

  it.each([
    ["another server refusal", () => json({ message: "Choose resources from this class's list." }, 422), "Choose resources from this class's list."],
    ["a network failure", () => Promise.reject(new TypeError("Failed to fetch")), "The server could not be reached."],
  ])("shows %s beside the picker, announces it and focuses the first checkbox, sending once", async (_, post, text) => {
    const user = userEvent.setup();
    const posts = referralApi({ post });
    renderComponent(<ReferralPanel classId="c1" studentId="s03" />);
    await screen.findByText("No referrals yet");
    await user.click(screen.getByRole("checkbox", { name: "Library and research help" }));
    const send = screen.getByRole("button", { name: "Send" });
    await user.click(send);
    const error = await screen.findByText(text);
    expect(error).toHaveAttribute("role", "alert");
    expectBeforeFirstCheckbox(error);
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Free tutoring centre" })).toHaveFocus());
    expect(send).not.toHaveFocus();
    expect(screen.getByLabelText("Message to the student (optional)")).not.toHaveAttribute("aria-invalid");
    expect(posts).toHaveLength(1);
    expect(await axeViolations()).toEqual([]);
  });

  it("lists earlier referrals with resource, message and date", async () => {
    referralApi({ referrals: [{ id: "r0", class_id: "c1", student_id: "s03", resource: LIBRARY, message: "Go early", created_at: "2026-01-05T09:00:00Z" }] });
    renderComponent(<ReferralPanel classId="c1" studentId="s03" />);
    const list = await screen.findByRole("list", { name: "Referrals so far" });
    expect(within(list).getByText("Library and research help")).toBeVisible();
    expect(within(list).getByText("Message: Go early")).toBeVisible();
    expect(within(list).getByText(/Referred on 5 Jan 2026/)).toBeVisible();
  });
});

describe("My focus switch (instructor)", () => {
  it("shows the state in text, says it applies to the class, and saves a change", async () => {
    const user = userEvent.setup();
    let on = false;
    const calls: unknown[] = [];
    mockApi(undefined, (url, init) => {
      if (url.pathname !== "/classes/c1/settings") return undefined;
      if (init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        calls.push(body);
        on = body.show_focus;
      }
      return json({ show_focus: on });
    });
    renderComponent(<FocusToggle classId="c1" />);
    const box = await screen.findByRole("checkbox", { name: "Show My focus to students" });
    expect(box).not.toBeChecked();
    expect(screen.getByText("My focus is off.")).toBeVisible();
    expect(screen.getByText("This applies to every student in this class.")).toBeVisible();
    await user.click(box);
    await screen.findByText("My focus is on.");
    expect(calls).toEqual([{ show_focus: true }]);
    expect(box).toBeChecked();
    expect(await axeViolations()).toEqual([]);
  });
});
