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

  it("turns a FastAPI 422 detail array into plain text and a message per field", async () => {
    stub(422, {
      detail: [
        { type: "less_than_equal", loc: ["body", "credits"], msg: "Input should be less than or equal to 10", ctx: { le: 10 } },
        { type: "missing", loc: ["body", "class_time"], msg: "Field required" },
      ],
    });
    const error = await apiGet("/me").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    const e = error as ApiError;
    expect(e.message).toBe("Credits can be at most 10. Class time is required.");
    expect(e.fields).toEqual({ credits: "Credits can be at most 10.", class_time: "Class time is required." });
  });

  it("uses the API's errors list for a 422 and hides a raw Pydantic payload", async () => {
    stub(422, { message: "Credits can be at most 10.", errors: [{ field: "credits", message: "Credits can be at most 10." }] });
    await expect(apiGet("/me")).rejects.toMatchObject({ status: 422, message: "Credits can be at most 10.", fields: { credits: "Credits can be at most 10." } });
    stub(422, { message: "[{'type': 'less_than_equal', 'loc': ('body', 'credits'), 'msg': 'Input should be less than or equal to 10'}]" });
    const raw = (await apiGet("/me").catch((e: unknown) => e)) as ApiError;
    expect(raw.message).not.toMatch(/loc|type/);
  });
});
