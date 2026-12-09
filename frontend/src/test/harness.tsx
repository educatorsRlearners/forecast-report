import { QueryClient } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { expect, vi } from "vitest";
import type { Me } from "../api/client";
import { App } from "../App";
import { AppProviders } from "../AppProviders";
import { LEVEL_LEGEND } from "../components/LevelChip";

export const ACCOUNTS: Record<string, Me> = {
  i1: { role: "instructor", displayName: "Demo instructor", classIds: ["c1", "c2"] },
  s01: { role: "student", displayName: "Amara Okafor", studentId: "s01", classIds: ["c1"] },
  t01: { role: "student", displayName: "Tomas Reyes", studentId: "t01", classIds: ["c2"] },
  adv1: { role: "advisor", displayName: "Demo advisor", classIds: [] },
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export const BOOTSTRAP = {
  klass: { id: "c1", instructor_id: "i1", name: "PHYS 204 Mechanics", term_id: "t1" },
  weeks: Array.from({ length: 16 }, (_, i) => ({ id: `w${i + 1}`, term_id: "t1", week_number: i + 1, start_date: "", end_date: "" })),
  latestCompleteWeekId: "w12",
};

export const CLASSES = [
  { id: "c1", instructor_id: "i1", name: "PHYS 204 Mechanics", term_id: "t1" },
  { id: "c2", instructor_id: "i1", name: "DATA 118 Intro to Data", term_id: "t1" },
];

type Handler = (url: URL, init: RequestInit | undefined, code: string) => Response | undefined | Promise<Response | undefined>;

/** Replace fetch with a stub. GET /me maps a known code to its account (anything else 401).
 * `extra` answers any other URL first; return undefined to fall through to 404. */
export function mockApi(accounts: Record<string, Me> = ACCOUNTS, extra?: Handler) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get("Authorization") ?? "";
    const code = auth.replace(/^Bearer /, "");
    const handled = await extra?.(new URL(url, "http://test"), init, code);
    if (handled) return handled;
    if (url === "/classes") return json(CLASSES);
    if (/^\/classes\/[^/]+\/bootstrap$/.test(url)) return json(BOOTSTRAP);
    if (url === "/me") {
      const me = accounts[code];
      return me
        ? new Response(JSON.stringify(me), { status: 200, headers: { "Content-Type": "application/json" } })
        : new Response(JSON.stringify({ message: "Missing or invalid Bearer token." }), { status: 401 });
    }
    return new Response("{}", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

export function renderApp(path = "/app/sign-in", options: { token?: string } = {}) {
  if (options.token) window.sessionStorage.setItem("league-table.token", options.token);
  window.history.replaceState(null, "", path);
  const queryClient = new QueryClient();
  const utils = render(
    <AppProviders queryClient={queryClient}>
      <App />
    </AppProviders>,
  );
  return { queryClient, ...utils };
}

export const LEGEND_LINK = "What the support levels mean";

/** Exactly one legend link and one "Support levels" legend listing LEVEL_LEGEND in order, or neither. */
export function expectLegend(present: boolean) {
  if (!present) {
    expect(screen.queryByRole("link", { name: LEGEND_LINK })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Support levels" })).toBeNull();
    return;
  }
  expect(screen.getAllByRole("link", { name: LEGEND_LINK })).toHaveLength(1);
  expect(screen.getAllByRole("heading", { level: 2, name: "Support levels" })).toHaveLength(1);
  const legend = screen.getByRole("region", { name: "Support levels" });
  expect(within(legend).getAllByRole("listitem").map((li) => li.textContent)).toEqual(
    LEVEL_LEGEND.map(({ level, text }) => `${level.label} (${level.code}) ${text}`),
  );
}

/** Tab until focus leaves #main, failing if `heading` ever takes focus. */
export async function expectNotTabbedTo(user: { tab: () => Promise<void> }, heading: HTMLElement) {
  const main = document.getElementById("main");
  let entered = false;
  for (let i = 0; i < 60; i++) {
    await user.tab();
    expect(document.activeElement).not.toBe(heading);
    const inside = main?.contains(document.activeElement) ?? false;
    if (entered && !inside) return;
    entered ||= inside;
  }
  throw new Error("focus never left the page content");
}
