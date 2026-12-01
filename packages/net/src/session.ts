/**
 * The session state of one net client (M06 contract §13.1): the access token (in this closure
 * only, never in storage or a URL, S2), its expiry, the signed-in Account, the change `version`
 * and listeners, and the single in-flight refresh through the httpOnly refresh cookie. A timer
 * refreshes the token `PROACTIVE_REFRESH_MS` before it expires, so a `keepalive` request (which
 * cannot wait for a refresh on `pagehide`) always has a valid token.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger, isToyArtError } from "@toyart/core";
import { PROACTIVE_REFRESH_MS, type Sender, type SessionAccess } from "./http_client.ts";
import { netErrors } from "./net_errors.ts";
import type { AccountInfo } from "./net_types.ts";

/** The body of every sign-in and refresh answer (`SessionResponse`, §9.7). */
export interface SessionResponseBody {
  readonly accessToken: string;
  /** Seconds until the access token expires. */
  readonly expiresIn: number;
  readonly account: AccountInfo;
}

/** The headers `refresh` and `logout` need besides the cookie (§9.4 CSRF rule). */
export const CSRF_HEADERS: Readonly<Record<string, string>> = { "X-ToyArt-Csrf": "1" };

/** The session of one net client. */
export interface Session extends SessionAccess {
  readonly account: AccountInfo | null;
  readonly version: number;
  /**
   * False for a tab-scoped guest (M09 §12): no Refresh Token exists, so neither the timer nor
   * `refresh()` calls the server. True otherwise (and while signed out).
   */
  readonly refreshable: boolean;
  /**
   * Applies a sign-in answer (guest, register, login, upgrade): always a change.
   * `refreshable: false` (default true) marks a session without a Refresh Token.
   */
  signIn(body: unknown, options?: { readonly refreshable?: boolean }): AccountInfo;
  /** Forgets the token and the Account (a change when someone was signed in). */
  signOut(): void;
  /**
   * POST /api/auth/refresh. Resolves to the Account, or null when the server has no session for
   * this cookie (TAE8608; a signed-in session is signed out locally with one TAE8005 warning).
   * Network failures (TAE8001) and other problems (TAE8002) reject. Concurrent calls share one
   * request.
   */
  refreshAccount(signal?: AbortSignal): Promise<AccountInfo | null>;
  onChange(listener: (account: AccountInfo | null) => void): () => void;
  /** Drops every listener and stops the refresh timer. */
  dispose(): void;
}

/** The timer the session schedules its background refresh with (tests inject one). */
export interface SessionTimers {
  /** Calls `callback` once after `delayMs`; returns a handle for `clear`. */
  set(callback: () => void, delayMs: number): unknown;
  /** Cancels a pending `set`. */
  clear(handle: unknown): void;
}

/**
 * `setTimeout`, unreferenced under Deno so a pending refresh never keeps a process (or a test)
 * alive.
 */
export const defaultSessionTimers: SessionTimers = {
  set(callback, delayMs) {
    const id = setTimeout(callback, delayMs);
    (globalThis as { Deno?: { unrefTimer(id: unknown): void } }).Deno?.unrefTimer(id);
    return id;
  },
  clear: (handle) => clearTimeout(handle as number),
};

/** True when two Account descriptions differ in anything but `lastSeenAt`. */
function accountChanged(a: AccountInfo | null, b: AccountInfo | null): boolean {
  if (a === null || b === null) return a !== b;
  return a.id !== b.id || a.displayName !== b.displayName || a.username !== b.username ||
    a.guest !== b.guest || a.roles.join(",") !== b.roles.join(",");
}

/** The body as a SessionResponse, or TAE8001 (not a ToyArtEngine answer). */
function readSessionBody(serverUrl: string, body: unknown): SessionResponseBody {
  const value = body as Partial<SessionResponseBody> | null;
  const account = value?.account as Partial<AccountInfo> | undefined;
  if (
    typeof value?.accessToken !== "string" || typeof value.expiresIn !== "number" ||
    typeof account?.id !== "string"
  ) {
    throw netErrors.serverUnavailable({ serverUrl, reason: "the session answer is malformed" });
  }
  const roles = Array.isArray(account.roles) ? [...account.roles] : ["player"];
  return {
    accessToken: value.accessToken,
    expiresIn: value.expiresIn,
    account: Object.freeze({
      id: account.id,
      displayName: String(account.displayName ?? ""),
      username: typeof account.username === "string" ? account.username : null,
      guest: account.guest === true,
      roles: Object.freeze(roles),
      createdAt: String(account.createdAt ?? ""),
      lastSeenAt: String(account.lastSeenAt ?? ""),
    }),
  };
}

/**
 * Creates the session of a client of `serverUrl`; `now` is the clock and `timers` schedule the
 * background refresh (tests inject both).
 */
export function createSession(
  send: Sender,
  serverUrl: string,
  now: () => number = Date.now,
  timers: SessionTimers = defaultSessionTimers,
): Session {
  const log = getLogger("net");
  const listeners = new Set<(account: AccountInfo | null) => void>();
  let token: string | null = null;
  let expiresAt = 0;
  let account: AccountInfo | null = null;
  let version = 0;
  let inFlight: Promise<AccountInfo | null> | null = null;
  let refreshTimer: unknown = null;
  let refreshable = true;

  const stopRefreshTimer = () => {
    if (refreshTimer !== null) timers.clear(refreshTimer);
    refreshTimer = null;
  };

  const notify = () => {
    version += 1;
    for (const listener of [...listeners]) listener(account);
  };

  /** Stores a session answer; `always` makes it a change even for the same Account. */
  const apply = (body: unknown, always: boolean, canRefresh = true): AccountInfo => {
    const session = readSessionBody(serverUrl, body);
    const previous = account;
    token = session.accessToken;
    expiresAt = now() + session.expiresIn * 1000;
    account = session.account;
    refreshable = canRefresh;
    if (canRefresh) scheduleRefresh(session.expiresIn * 1000);
    else stopRefreshTimer();
    if (always || accountChanged(previous, account)) notify();
    return session.account;
  };

  const signOut = () => {
    stopRefreshTimer();
    const wasSignedIn = account !== null || token !== null;
    token = null;
    expiresAt = 0;
    account = null;
    refreshable = true;
    if (wasSignedIn) notify();
  };

  /** The server has no session for this browser: sign out locally (TAE8005 when one was signed in). */
  const endSession = (): null => {
    if (account !== null) log.warn(netErrors.sessionEnded({ serverUrl }));
    signOut();
    return null;
  };

  const doRefresh = async (signal?: AbortSignal): Promise<AccountInfo | null> => {
    try {
      const response = await send("POST", "/api/auth/refresh", { headers: CSRF_HEADERS, signal });
      // 204: no refresh cookie reached the server, so there is no session (anonymous page load).
      if (response.status === 204) return endSession();
      return apply(response.body, account === null);
    } catch (error) {
      if (!isToyArtError(error, "TAE8002") || error.details.code !== "TAE8608") throw error;
      return endSession();
    }
  };

  const refreshAccount = (signal?: AbortSignal): Promise<AccountInfo | null> => {
    inFlight ??= doRefresh(signal).finally(() => {
      inFlight = null;
    });
    return inFlight;
  };

  /**
   * Refreshes `PROACTIVE_REFRESH_MS` before a token of `lifetimeMs` expires. A token that short
   * is not scheduled (it would refresh in a loop); requests refresh it on demand instead.
   */
  function scheduleRefresh(lifetimeMs: number): void {
    stopRefreshTimer();
    if (lifetimeMs <= PROACTIVE_REFRESH_MS) return;
    refreshTimer = timers.set(() => {
      refreshTimer = null;
      // A failed refresh (offline) is retried on demand by the next request.
      refreshAccount().catch((error) => log.debug("background refresh failed", error));
    }, lifetimeMs - PROACTIVE_REFRESH_MS);
  }

  return {
    get account() {
      return account;
    },
    get version() {
      return version;
    },
    get refreshable() {
      return refreshable;
    },
    token: () => token,
    expiresAt: () => expiresAt,
    now,
    async refresh() {
      // A tab-scoped guest has no Refresh Token; a refresh would use another tab's cookie.
      if (!refreshable) return false;
      const previous = token;
      const refreshed = await refreshAccount();
      return refreshed !== null && token !== null && token !== previous;
    },
    refreshAccount,
    signIn: (body, options) => apply(body, true, options?.refreshable !== false),
    signOut,
    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    dispose() {
      stopRefreshTimer();
      listeners.clear();
    },
  };
}
