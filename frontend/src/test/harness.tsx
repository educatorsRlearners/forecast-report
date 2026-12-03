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

/** Replace fetch with a stub of GET /me: a known code returns its account, anything else 401. */
export function mockApi(accounts: Record<string, Me> = ACCOUNTS) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get("Authorization") ?? "";
    const code = auth.replace(/^Bearer /, "");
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
