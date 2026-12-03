import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiGet, configureApi } from "../api/client";

afterEach(() => {
  vi.unstubAllGlobals();
  configureApi({ getToken: () => null, onUnauthorized: () => {}, onForbidden: () => {} });
});

function stub(status: number, body: unknown = { message: "nope" }) {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("api client", () => {
  it("sends the Bearer token", async () => {
    const fn = stub(200, { role: "student", displayName: "A", classIds: [] });
    configureApi({ getToken: () => "s01", onUnauthorized: vi.fn(), onForbidden: vi.fn() });
    await apiGet("/me");
    const init = (fn.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer s01");
  });

  it("maps 401 to sign-out and a typed error", async () => {
    stub(401);
    const onUnauthorized = vi.fn();
    configureApi({ getToken: () => "x", onUnauthorized, onForbidden: vi.fn() });
    await expect(apiGet("/me")).rejects.toMatchObject({ kind: "unauthorized", status: 401 });
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });

  it("does not sign out when an explicit code is tried and rejected", async () => {
    stub(401);
    const onUnauthorized = vi.fn();
    configureApi({ getToken: () => null, onUnauthorized, onForbidden: vi.fn() });
    await expect(apiGet("/me", { token: "bad" })).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it("maps 403 to the 403 screen handler", async () => {
    stub(403);
    const onForbidden = vi.fn();
    configureApi({ getToken: () => "s01", onUnauthorized: vi.fn(), onForbidden });
    await expect(apiGet("/me")).rejects.toMatchObject({ kind: "forbidden", status: 403 });
    expect(onForbidden).toHaveBeenCalledOnce();
  });

  it("reports a network failure as a typed error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    await expect(apiGet("/me")).rejects.toMatchObject({ kind: "network", status: null });
  });
});
