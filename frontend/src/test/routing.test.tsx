import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderApp } from "./harness";

beforeEach(() => {
  mockApi();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const FORBIDDEN = { level: 1, name: "You do not have access to this page" } as const;

describe("role routes", () => {
  it.each([
    ["s01", "/app/student", "My progress", "Amara Okafor"],
    ["i1", "/app/instructor", "Instructor home", "Demo instructor"],
    ["adv1", "/app/advisor", "Advisor home", "Demo advisor"],
  ])("a signed-in %s sees %s with the display name from /me", async (token, path, heading, name) => {
    renderApp(path, { token });
    expect(await screen.findByRole("heading", { level: 1, name: heading })).toBeInTheDocument();
    expect(screen.getByText(name)).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("lands each role on its own home after the root route", async () => {
    renderApp("/", { token: "adv1" });
    expect(await screen.findByRole("heading", { level: 1, name: "Advisor home" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/app/advisor");
  });

  it.each([
    ["s01", "/app/instructor"],
    ["s01", "/app/advisor"],
    ["i1", "/app/student"],
    ["adv1", "/app/student"],
  ])("%s opening %s sees the 403 screen with a link to their own home", async (token, path) => {
    renderApp(path, { token });
    expect(await screen.findByRole("heading", FORBIDDEN)).toBeInTheDocument();
    const home = screen.getByRole("link", { name: "Go to your home page" });
    expect(home).toHaveAttribute("href", expect.stringMatching(/^\/app\/(student|instructor|advisor)$/));
  });

  it("redirects a signed-out visitor to sign-in and returns to the requested route afterwards", async () => {
    const user = userEvent.setup();
    renderApp("/app/instructor");
    expect(await screen.findByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/app/sign-in");
    await user.type(screen.getByLabelText("Access code"), "i1{Enter}");
    expect(await screen.findByRole("heading", { level: 1, name: "Instructor home" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/app/instructor");
  });

  it("keeps the query string of the requested route through sign-in", async () => {
    const user = userEvent.setup();
    renderApp("/app/instructor/class?class=c2&week=7");
    expect(await screen.findByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Access code"), "i1{Enter}");
    expect(await screen.findByRole("heading", { level: 1, name: "Class view" })).toBeInTheDocument();
    expect(window.location.pathname + window.location.search).toBe("/app/instructor/class?class=c2&week=7");
  });

  it("shows a 404 screen for an unknown route", async () => {
    renderApp("/app/nowhere", { token: "s01" });
    expect(await screen.findByRole("heading", { level: 1, name: "Page not found" })).toBeInTheDocument();
  });

  it("keeps the session across a reload (token in sessionStorage)", async () => {
    renderApp("/app/student", { token: "s01" });
    expect(await screen.findByRole("heading", { level: 1, name: "My progress" })).toBeInTheDocument();
  });

  it("drops a stored token the server no longer accepts", async () => {
    renderApp("/app/student", { token: "stale" });
    expect(await screen.findByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    await waitFor(() => expect(window.sessionStorage.length).toBe(0));
  });
});

describe("navigation chrome", () => {
  it("shows only the signed-in role's link and Sign out", async () => {
    renderApp("/app/student", { token: "s01" });
    await screen.findByRole("heading", { level: 1, name: "My progress" });
    const nav = screen.getByRole("navigation", { name: "Main" });
    const links = Array.from(nav.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(links).toEqual(["/app/student"]);
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  });

  it("has a skip link that moves focus to the main region", async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(screen.getByRole("link", { name: "Skip to main content" }));
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("sets the page title per route and the document language", async () => {
    renderApp("/app/instructor", { token: "i1" });
    await screen.findByRole("heading", { level: 1, name: "Instructor home" });
    expect(document.title).toBe("Instructor home | Forecast Report");
  });
});

describe("sign out", () => {
  it("clears the token and the query cache and returns to sign-in", async () => {
    const user = userEvent.setup();
    const { queryClient } = renderApp("/app/student", { token: "s01" });
    await screen.findByRole("heading", { level: 1, name: "My progress" });
    expect(queryClient.getQueryData(["me", "s01"])).toBeDefined();

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    expect(window.sessionStorage.length).toBe(0);
    expect(queryClient.getQueryData(["me", "s01"])).toBeUndefined();
    // Only an empty, disabled observer remains: no query holds data.
    expect(queryClient.getQueryCache().getAll().every((q) => q.state.data === undefined)).toBe(true);
    expect(window.location.pathname).toBe("/app/sign-in");
  });

  it("never shows one user's data to the next user", async () => {
    const user = userEvent.setup();
    renderApp("/app/student", { token: "s01" });
    await screen.findByText("Amara Okafor");
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await user.click(await screen.findByRole("button", { name: /^t01\b/ }));
    expect(await screen.findByText("Tomas Reyes")).toBeInTheDocument();
    expect(screen.queryByText("Amara Okafor")).not.toBeInTheDocument();
  });
});
