/**
 * An in-memory fake of the Game server's auth and Account routes (M06 contract §9.7, §13.1):
 * guest, register, login, refresh with rotation and reuse detection, logout, upgrade, the Account
 * and its settings document, with problem bodies (§4.4). Every TS test of `@toyart/net` and the
 * engine's settings mirror runs against it.
 *
 * `browser()` returns a fetch with its own cookie jar (the httpOnly `toyart_refresh` cookie, sent
 * only to `/api/auth/*`), so two browsers can share one fake server. `intercept` answers requests
 * before the routes do (delays, outages, other origins).
 *
 * Tests only; import it by relative path.
 *
 * @module
 */

import { fakeRoutes, type FakeState, type RouteAnswer } from "./fake_routes.ts";

/** One request the fake server received (headers lower-cased). */
export interface FakeRequest {
  readonly method: string;
  readonly url: string;
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string | null;
  readonly keepalive: boolean;
}

/** Answers a request before the routes do; undefined falls through to the routes. */
export type FakeInterceptor = (
  request: FakeRequest,
) => Response | Promise<Response> | undefined;

/** One browser: a fetch with its own cookie jar. */
export interface FakeBrowser {
  readonly fetch: typeof fetch;
  /** The current refresh cookie value, or null. */
  refreshCookie(): string | null;
}

/** Options of createFakeServer. */
export interface FakeServerOptions {
  /** Origin of the fake. Default "http://localhost:5080". */
  readonly url?: string;
  /** Access token lifetime the answers announce, in seconds. Default 900. */
  readonly accessTokenLifetimeSeconds?: number;
}

/** The fake Game server. */
export interface FakeServer {
  readonly url: string;
  /** Every request in arrival order (also intercepted ones). */
  readonly requests: readonly FakeRequest[];
  /** Every access and refresh token the fake issued (S2 scans). */
  readonly issuedTokens: readonly string[];
  /** The fetch of a default browser. */
  readonly fetch: typeof fetch;
  /** A new browser with an empty cookie jar. */
  browser(): FakeBrowser;
  /** Answers requests first; set to null to remove. */
  intercept: FakeInterceptor | null;
  /** The stored settings text of an Account (null: none). */
  accountSettings(accountId: string): string | null;
  /** Stores (or with null removes) an Account's settings text directly. */
  setAccountSettings(accountId: string, text: string | null): void;
  /** Makes every access token issued so far invalid (as after a server restart without a key). */
  expireAccessTokens(): void;
  /** Requests whose path starts with `prefix`. */
  requestsTo(prefix: string): FakeRequest[];
}

/** Lower-cased header record of a Headers-like value. */
function headerRecord(headers: HeadersInit | undefined): Record<string, string> {
  const record: Record<string, string> = {};
  new Headers(headers).forEach((value, key) => {
    record[key] = value;
  });
  return record;
}

/** The request body as text (strings and JSON text only; tests send nothing else). */
async function bodyText(body: BodyInit | null | undefined): Promise<string | null> {
  if (body === undefined || body === null) return null;
  return await new Response(body).text();
}

/** Creates a fake Game server. */
export function createFakeServer(options: FakeServerOptions = {}): FakeServer {
  const url = options.url ?? "http://localhost:5080";
  const requests: FakeRequest[] = [];
  const state: FakeState = {
    accessTokenLifetimeSeconds: options.accessTokenLifetimeSeconds ?? 900,
    accounts: new Map(),
    sessions: new Map(),
    accessTokens: new Map(),
    refreshTokens: new Map(),
    settings: new Map(),
    issued: [],
  };
  const routes = fakeRoutes(state);

  const browser = (): FakeBrowser => {
    let cookie: string | null = null;
    const fetchFn = async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const target = new URL(input instanceof Request ? input.url : String(input));
      const request: FakeRequest = {
        method: (init.method ?? "GET").toUpperCase(),
        url: target.href,
        path: target.pathname,
        headers: headerRecord(init.headers),
        body: await bodyText(init.body),
        keepalive: init.keepalive === true,
      };
      requests.push(request);
      const intercepted = server.intercept?.(request);
      if (intercepted !== undefined) return await intercepted;
      if (target.origin !== url) throw new TypeError(`fetch failed: ${target.origin} is offline`);
      // The cookie is Path=/api/auth and SameSite=Strict: sent only to those routes.
      const sendCookie = request.path.startsWith("/api/auth/") && init.credentials !== "omit";
      const answer: RouteAnswer = routes(request, sendCookie ? cookie : null);
      if (answer.cookie !== undefined) cookie = answer.cookie;
      return answer.response;
    };
    return { fetch: fetchFn as typeof fetch, refreshCookie: () => cookie };
  };

  const main = browser();
  const server: FakeServer = {
    url,
    requests,
    issuedTokens: state.issued,
    fetch: main.fetch,
    browser,
    intercept: null,
    accountSettings: (accountId) => state.settings.get(accountId) ?? null,
    setAccountSettings(accountId, text) {
      if (text === null) state.settings.delete(accountId);
      else state.settings.set(accountId, text);
    },
    expireAccessTokens() {
      state.accessTokens.clear();
    },
    requestsTo: (prefix) => requests.filter((request) => request.path.startsWith(prefix)),
  };
  return server;
}
