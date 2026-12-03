// The only code in the app that calls fetch. It sends the Bearer token, maps
// 401 to sign-out and 403 to the 403 screen, and exposes failures as ApiError.
import type { paths } from "./schema";

export type ApiErrorKind = "unauthorized" | "forbidden" | "not-found" | "http" | "network";

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | null;

  constructor(kind: ApiErrorKind, status: number | null, message: string) {
    super(message);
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
  try {
    const body = (await response.json()) as { message?: string; detail?: string };
    message = body.message ?? body.detail ?? message;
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
  throw new ApiError("http", response.status, message);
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
