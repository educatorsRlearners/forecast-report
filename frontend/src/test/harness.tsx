import { QueryClient } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { vi } from "vitest";
import type { Me } from "../api/client";
import { App } from "../App";
import { AppProviders } from "../AppProviders";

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
