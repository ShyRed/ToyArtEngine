/**
 * The Access Token for the realtime `Hello` (M09 contract §11.3): "the Session's current token,
 * refreshed first when it expires within 60 s".
 *
 * `@toyart/net` keeps the token inside its session closure and exposes no accessor, so the engine
 * observes it where it travels: `createGameNetClient` passes the net client a `fetch` wrapper that
 * reads the `accessToken` and `expiresIn` of every sign-in answer (`/api/auth/*`) and the bearer
 * token of every authorized request. The token stays in memory only (never in storage, a URL or a
 * log line; M06 S2). A token that expires within 60 s is refreshed by sending one authorized
 * request (`GET /api/account`), whose proactive refresh renews it.
 *
 * Internal module.
 *
 * @module
 */

import type { NetClient } from "@toyart/net";

/** A token this close to its expiry is refreshed before a Hello (TUNED, §11.3). */
export const TOKEN_REFRESH_MARGIN_MS = 60_000;

/** Watches the access tokens that pass through one net client's `fetch`. */
export interface AccessTokenTracker {
  /** The `fetch` to give `createNetClient`. */
  readonly fetch: typeof fetch;
  /** The last token seen, or null. */
  readonly token: string | null;
  /** `performance.now()` ms when {@link token} expires (0 when only seen in a request header). */
  readonly expiresAt: number;
}

/** `/api/auth/guest`, `register`, `login`, `refresh` and `upgrade` answer with a session. */
const SESSION_PATH = /\/api\/auth\/(guest|register|login|refresh|upgrade)$/;

/** Wraps `base` (default: the global fetch) so the tokens passing through it are recorded. */
export function createAccessTokenTracker(
  base: typeof fetch = (input, init) => globalThis.fetch(input, init),
  now: () => number = () => performance.now(),
): AccessTokenTracker {
  let token: string | null = null;
  let expiresAt = 0;
  const wrapped: typeof fetch = async (input, init) => {
    const bearer = new Headers(init?.headers).get("Authorization");
    if (bearer !== null && bearer.startsWith("Bearer ")) {
      const sent = bearer.slice("Bearer ".length);
      if (sent !== token) {
        token = sent;
        expiresAt = 0;
      }
    }
    const response = await base(input, init);
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (response.ok && SESSION_PATH.test(new URL(url, "http://localhost").pathname)) {
      try {
        const body = await response.clone().json() as {
          accessToken?: unknown;
          expiresIn?: unknown;
        };
        if (typeof body.accessToken === "string" && typeof body.expiresIn === "number") {
          token = body.accessToken;
          expiresAt = now() + body.expiresIn * 1000;
        }
      } catch {
        // Not a session answer: the net client reports it (TAE8001).
      }
    }
    return response;
  };
  return {
    fetch: wrapped,
    get token() {
      return token;
    },
    get expiresAt() {
      return expiresAt;
    },
  };
}

/**
 * The realtime `accessToken` callback of a Game: null while no Account is signed in; the tracked
 * token while it lives longer than {@link TOKEN_REFRESH_MARGIN_MS}; otherwise one authorized
 * request first (which refreshes a token close to its expiry), then the token it carried.
 */
export function realtimeAccessToken(
  net: NetClient,
  tracker: AccessTokenTracker,
  now: () => number = () => performance.now(),
): () => Promise<string | null> {
  return async () => {
    if (net.auth.account === null) return null;
    if (tracker.token !== null && tracker.expiresAt - now() > TOKEN_REFRESH_MARGIN_MS) {
      return tracker.token;
    }
    try {
      await net.http.request("GET", "/api/account");
    } catch {
      // Offline or the session ended: send what is known; a Resume Token may still work.
    }
    return net.auth.account === null ? null : tracker.token;
  };
}
