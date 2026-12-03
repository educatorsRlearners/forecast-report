// The only code in the app that calls fetch. It sends the Bearer token, maps
// 401 to sign-out and 403 to the 403 screen, and exposes failures as ApiError.
import type { paths } from "./schema";

export type ApiErrorKind = "unauthorized" | "forbidden" | "not-found" | "http" | "network";

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | null;
  /** On a 422: the plain message for each invalid field, keyed by the API's field name. */
  readonly fields: Record<string, string>;

  constructor(kind: ApiErrorKind, status: number | null, message: string, fields: Record<string, string> = {}) {
    super(message);
    this.fields = fields;
    this.name = "ApiError";
    this.kind = kind;
    this.status = status;
  }
}

export interface ApiHandlers {
  getToken: () => string | null;
  /** Called on a 401 (not for requests made with an explicit token). */
  onUnauthorized: () => void;
  /** Called on a 403. */
  onForbidden: () => void;
}

let handlers: ApiHandlers = { getToken: () => null, onUnauthorized: () => {}, onForbidden: () => {} };

export function configureApi(next: ApiHandlers): void {
  handlers = next;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /** Use this token instead of the signed-in one, and skip the 401 handler (used to try a code at sign-in). */
  token?: string;
  signal?: AbortSignal;
}

/** A raw Pydantic payload (a Python list repr) must never reach the screen. */
function plainMessage(message: string | undefined): string | undefined {
  if (message && /^\[\{.*'(loc|msg|type)'/s.test(message)) return "Some values are not valid. Check the fields and try again.";
  return message;
}

interface ValidationDetail {
  loc?: (string | number)[];
  msg?: string;
  type?: string;
  ctx?: Record<string, unknown>;
}

/** Turns one FastAPI/Pydantic 422 detail entry into a plain sentence naming the field and limit. */
export function readableValidationError(entry: ValidationDetail): { field: string; message: string } {
  const names = (entry.loc ?? []).filter((p): p is string => typeof p === "string" && !["body", "query", "path"].includes(p));
  const field = names[names.length - 1] ?? "value";
  const label = field.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  const ctx = entry.ctx ?? {};
  switch (entry.type) {
    case "less_than_equal":
      return { field, message: `${label} can be at most ${String(ctx.le)}.` };
    case "less_than":
      return { field, message: `${label} must be less than ${String(ctx.lt)}.` };
    case "greater_than_equal":
      return { field, message: `${label} must be at least ${String(ctx.ge)}.` };
    case "greater_than":
      return { field, message: `${label} must be more than ${String(ctx.gt)}.` };
    case "missing":
      return { field, message: `${label} is required.` };
    default:
      return { field, message: `${label} is not valid.` };
  }
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const explicit = options.token !== undefined;
  const token = explicit ? options.token : handlers.getToken();
  const headers: Record<string, string> = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
    throw new ApiError("network", null, "The server could not be reached.");
  }

  if (response.ok) {
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  let message = response.statusText || `Request failed (${response.status})`;
  let fields: Record<string, string> = {};
  try {
    const body = (await response.json()) as { message?: string; detail?: unknown; errors?: { field: string; message: string }[] };
    if (Array.isArray(body.errors)) fields = Object.fromEntries(body.errors.map((e) => [e.field, e.message]));
    if (Array.isArray(body.detail)) {
      const parsed = body.detail.map(readableValidationError);
      fields = { ...Object.fromEntries(parsed.map((e) => [e.field, e.message])), ...fields };
      message = parsed.map((e) => e.message).join(" ");
    } else {
      message = plainMessage(body.message) ?? (typeof body.detail === "string" ? body.detail : undefined) ?? message;
    }
  } catch {
    // not JSON: keep the status text
  }

  if (response.status === 401) {
    if (!explicit) handlers.onUnauthorized();
    throw new ApiError("unauthorized", 401, message);
  }
  if (response.status === 403) {
    handlers.onForbidden();
    throw new ApiError("forbidden", 403, message);
  }
  if (response.status === 404) throw new ApiError("not-found", 404, message);
  throw new ApiError("http", response.status, message, fields);
}

// Typed GET for paths without path parameters; later phases extend this as they need.
type JsonOf<R> = R extends { content: { "application/json": infer B } } ? B : never;
type GetPath = {
  [P in keyof paths]: paths[P] extends { get: { responses: { 200: unknown } } } ? P : never;
}[keyof paths];
type GetResponse<P extends GetPath> = paths[P] extends { get: { responses: { 200: infer R } } } ? JsonOf<R> : never;

export function apiGet<P extends GetPath & string>(path: P, options: Omit<RequestOptions, "method" | "body"> = {}) {
  return request<GetResponse<P>>(path, { ...options, method: "GET" });
}

export type Me = GetResponse<"/me">;
export type Role = Me["role"];
