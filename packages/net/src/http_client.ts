/**
 * HTTP to the Game server (M06 contract §13.1): `createSender` sends one request and turns the
 * answer into a `NetResponse` or a ToyArtError; `createHttpClient` adds the access token, the
 * proactive refresh and the one refresh-and-retry on a 401 TAE8606 (neither for `keepalive`
 * requests, which must leave before the page unloads).
 *
 * Problem answers (`application/problem+json` with a `code`) throw TAE8002; network failures and
 * answers that are not from a ToyArtEngine server (HTML, a 404 without a problem body) throw
 * TAE8001. The access token travels only in the `Authorization` header (S2).
 *
 * Internal module.
 *
 * @module
 */

import { isToyArtError, type ValidationProblem } from "@toyart/core";
import { netErrors } from "./net_errors.ts";
import type { NetHttp, NetResponse } from "./net_types.ts";

/** HTTP methods of `NetHttp.request`. */
export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Options of one request (the `NetHttp.request` options). */
export interface RequestOptions {
  readonly json?: unknown;
  readonly body?: BodyInit;
  readonly headers?: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
  readonly keepalive?: boolean;
  /** Read a successful non-JSON answer as bytes (`NetResponse.bytes`). */
  readonly binary?: boolean;
}

/** A request option set plus the access token to send (null: none). */
export interface SendOptions extends RequestOptions {
  readonly accessToken?: string | null;
}

/** Sends one request; throws TAE8001 or TAE8002 as described in the module doc. */
export type Sender = <T>(
  method: HttpMethod,
  path: string,
  options?: SendOptions,
) => Promise<NetResponse<T>>;

/**
 * A token this close to its expiry is refreshed before the request is sent (TUNED 60 s, contract
 * §13.1).
 */
export const PROACTIVE_REFRESH_MS = 60_000;

/** The page origin in browsers, or undefined (Deno, workers without a location). */
export function pageOrigin(): string | undefined {
  const location = (globalThis as { location?: { origin?: string } }).location;
  return typeof location?.origin === "string" && location.origin !== "null"
    ? location.origin
    : undefined;
}

/** True for `application/json`, `application/problem+json` and other `+json` types. */
function isJsonType(contentType: string): boolean {
  return /^application\/([\w.-]+\+)?json\b/i.test(contentType.trim());
}

/** The `problems` of a problem body as validation problems (other item shapes become text). */
function problemItems(value: unknown): ValidationProblem[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    const record = (typeof item === "object" && item !== null ? item : {}) as Record<
      string,
      unknown
    >;
    return {
      path: typeof record.path === "string" ? record.path : "",
      message: typeof record.message === "string" ? record.message : JSON.stringify(item),
    };
  });
}

/** Parses JSON text, or undefined when it does not parse. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Creates the sender of one server: `serverUrl + path`, cookies per the origin rule of §13.1. */
export function createSender(serverUrl: string, fetchFn: typeof fetch): Sender {
  // The refresh cookie is same-origin by design; another origin needs "include" (not supported
  // for cookies in M06, see the README).
  const credentials: RequestCredentials = pageOrigin() === new URL(serverUrl).origin
    ? "same-origin"
    : "include";
  const unavailable = (reason: string) => netErrors.serverUnavailable({ serverUrl, reason });

  return async <T>(
    method: HttpMethod,
    path: string,
    options: SendOptions = {},
  ): Promise<NetResponse<T>> => {
    const headers = new Headers(options.headers);
    let body = options.body;
    if (options.json !== undefined) {
      headers.set("Content-Type", "application/json");
      body = JSON.stringify(options.json);
    }
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    if (options.accessToken) headers.set("Authorization", `Bearer ${options.accessToken}`);
    let response: Response;
    try {
      response = await fetchFn(serverUrl + path, {
        method,
        headers,
        body,
        credentials,
        signal: options.signal,
        keepalive: options.keepalive === true,
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      throw unavailable(error instanceof Error ? error.message : String(error));
    }
    const contentType = response.headers.get("Content-Type") ?? "";
    if (options.binary === true && response.ok && !isJsonType(contentType)) {
      const bytes = await response.arrayBuffer();
      return { status: response.status, body: null, headers: response.headers, text: "", bytes };
    }
    const text = await response.text().catch(() => "");
    const json = isJsonType(contentType) && text !== "" ? parseJson(text) : undefined;
    if (!response.ok) {
      const problem = json as Record<string, unknown> | undefined;
      if (typeof problem === "object" && problem !== null && typeof problem.code === "string") {
        throw netErrors.requestFailed({
          method,
          path,
          status: response.status,
          code: problem.code,
          title: typeof problem.title === "string" ? problem.title : response.statusText,
        }, problemItems(problem.problems));
      }
      throw unavailable(`${method} ${path} answered ${response.status} without a problem body`);
    }
    if (response.status === 204 || text === "") {
      return { status: response.status, body: null, headers: response.headers, text };
    }
    if (isJsonType(contentType)) {
      if (json === undefined) throw unavailable(`${method} ${path} answered malformed JSON`);
      return { status: response.status, body: json as T, headers: response.headers, text };
    }
    if (/^text\/html\b/i.test(contentType)) {
      throw unavailable(`${method} ${path} answered HTML, not a ToyArtEngine server`);
    }
    return { status: response.status, body: null, headers: response.headers, text };
  };
}

/** What the HTTP client needs from the session (`session.ts`). */
export interface SessionAccess {
  /** The access token, or null when signed out. */
  token(): string | null;
  /** When the access token expires (ms since the epoch, the session clock). */
  expiresAt(): number;
  /** The session clock (ms since the epoch). */
  now(): number;
  /** One shared refresh; true when a new access token arrived. */
  refresh(): Promise<boolean>;
}

/** True for a problem answer 401 TAE8606 (missing, invalid, expired or revoked access token). */
export function isNotAuthenticated(error: unknown): boolean {
  return isToyArtError(error, "TAE8002") && error.details.code === "TAE8606";
}

/** Creates `NetHttp`: the access token, the proactive refresh and one refresh-and-retry. */
export function createHttpClient(send: Sender, session: SessionAccess): NetHttp {
  return {
    async request<T>(
      method: HttpMethod,
      path: string,
      options: RequestOptions = {},
    ): Promise<NetResponse<T>> {
      // A keepalive request (pagehide) is sent at once: a refresh fetch first would be cancelled
      // by the unload and the request never sent. The session's refresh timer keeps its token
      // valid; a 401 is not retried either, because the page is gone.
      const keepalive = options.keepalive === true;
      if (
        !keepalive && session.token() !== null &&
        session.expiresAt() - session.now() < PROACTIVE_REFRESH_MS
      ) {
        await session.refresh();
      }
      const token = session.token();
      try {
        return await send<T>(method, path, { ...options, accessToken: token });
      } catch (error) {
        if (keepalive || token === null || !isNotAuthenticated(error)) throw error;
        // Another request may have refreshed meanwhile; refresh only when the token is unchanged.
        const current = session.token();
        const refreshed = current !== null && current !== token ? true : await session.refresh();
        if (!refreshed || session.token() === null) throw error;
        return await send<T>(method, path, { ...options, accessToken: session.token() });
      }
    },
  };
}
