/**
 * The routes of the fake Game server (`fake_server.ts`): §9.7 auth and Account routes with the
 * status codes and problem bodies of §4.4 and §15. In-memory and synchronous; passwords are kept
 * in plain text because nothing leaves the test process.
 *
 * Tests only.
 *
 * @module
 */

import type { FakeRequest } from "./fake_server.ts";

/** A fake Account record. */
export interface FakeAccount {
  id: string;
  displayName: string;
  username: string | null;
  password: string | null;
  roles: string[];
  createdAt: string;
  lastSeenAt: string;
}

/** The fake server's state. */
export interface FakeState {
  readonly accessTokenLifetimeSeconds: number;
  readonly accounts: Map<string, FakeAccount>;
  /** Session id → Account id and revocation. */
  readonly sessions: Map<string, { accountId: string; revoked: boolean }>;
  /** Access token → session id. */
  readonly accessTokens: Map<string, string>;
  /** Refresh token → session id and whether it was used (rotation, reuse detection). */
  readonly refreshTokens: Map<string, { sessionId: string; used: boolean }>;
  /** Account id → settings document text. */
  readonly settings: Map<string, string>;
  /** Every token issued. */
  readonly issued: string[];
}

/** A route's answer plus the cookie change (undefined: unchanged; null: cleared). */
export interface RouteAnswer {
  readonly response: Response;
  readonly cookie?: string | null;
}

const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const SETTINGS_MAX_BYTES = 16 * 1024;
const TITLES: Readonly<Record<string, string>> = {
  TAE8505: "Unknown API route",
  TAE8601: "Invalid credentials",
  TAE8603: "Weak password",
  TAE8604: "Username taken",
  TAE8605: "Invalid account field",
  TAE8606: "Not authenticated",
  TAE8608: "Refresh rejected",
  TAE8609: "Not a guest",
  TAE8610: "Invalid account settings",
  TAE8613: "Missing CSRF header",
};

/** A random token (base64url of 32 bytes). */
function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** A problem answer (§4.4). */
export function problem(
  status: number,
  code: string,
  problems?: readonly { path: string; message: string }[],
): Response {
  const body = {
    type: `https://github.com/ShyRed/ToyArtEngine/blob/main/docs/errors.md#${code.toLowerCase()}`,
    title: TITLES[code] ?? code,
    status,
    code,
    detail: `${TITLES[code] ?? code} (fake server).`,
    ...(problems === undefined ? {} : { problems }),
  };
  const headers: Record<string, string> = { "Content-Type": "application/problem+json" };
  if (status === 401) headers["WWW-Authenticate"] = "Bearer";
  return new Response(JSON.stringify(body), { status, headers });
}

/** A JSON answer. */
function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

/** Parses a JSON request body as an object (empty object for none or invalid). */
function bodyObject(request: FakeRequest): Record<string, unknown> {
  try {
    const value = JSON.parse(request.body ?? "{}");
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

/** Creates the route handler over `state`. */
export function fakeRoutes(
  state: FakeState,
): (request: FakeRequest, cookie: string | null) => RouteAnswer {
  let guests = 0;

  const dto = (account: FakeAccount) => ({
    id: account.id,
    displayName: account.displayName,
    username: account.username,
    guest: account.username === null,
    roles: [...account.roles].sort(),
    createdAt: account.createdAt,
    lastSeenAt: account.lastSeenAt,
  });

  /** Issues an access token and a refresh token for `sessionId`. */
  const issue = (status: number, sessionId: string): RouteAnswer => {
    const session = state.sessions.get(sessionId)!;
    const account = state.accounts.get(session.accountId)!;
    account.lastSeenAt = new Date().toISOString();
    const accessToken = `tae1.${randomToken()}`;
    const refreshToken = randomToken();
    state.accessTokens.set(accessToken, sessionId);
    state.refreshTokens.set(refreshToken, { sessionId, used: false });
    state.issued.push(accessToken, refreshToken);
    return {
      response: json(status, {
        accessToken,
        expiresIn: state.accessTokenLifetimeSeconds,
        account: dto(account),
      }),
      cookie: refreshToken,
    };
  };

  const newSession = (status: number, accountId: string): RouteAnswer => {
    const sessionId = crypto.randomUUID();
    state.sessions.set(sessionId, { accountId, revoked: false });
    return issue(status, sessionId);
  };

  const createAccount = (fields: Partial<FakeAccount>): FakeAccount => {
    const time = new Date().toISOString();
    const account: FakeAccount = {
      id: crypto.randomUUID(),
      displayName: fields.displayName ?? `Guest-${String(++guests).padStart(4, "0")}`,
      username: fields.username ?? null,
      password: fields.password ?? null,
      roles: ["player"],
      createdAt: time,
      lastSeenAt: time,
    };
    state.accounts.set(account.id, account);
    return account;
  };

  /** The Account of a valid `Authorization: Bearer` token, or null. */
  const authorized = (request: FakeRequest): FakeAccount | null => {
    const header = request.headers["authorization"] ?? "";
    const sessionId = header.startsWith("Bearer ")
      ? state.accessTokens.get(header.slice(7))
      : undefined;
    const session = sessionId === undefined ? undefined : state.sessions.get(sessionId);
    if (session === undefined || session.revoked) return null;
    return state.accounts.get(session.accountId) ?? null;
  };

  /** Credential problems of register and upgrade (422 TAE8605 / TAE8603, 409 TAE8604). */
  const credentialProblem = (username: string, password: string): Response | null => {
    if (!USERNAME.test(username)) {
      return problem(422, "TAE8605", [{ path: "username", message: "breaks the username rule" }]);
    }
    if (password.length < 10) {
      return problem(422, "TAE8603", [{
        path: "password",
        message: "must have at least 10 characters",
      }]);
    }
    for (const account of state.accounts.values()) {
      if (account.username === username) return problem(409, "TAE8604");
    }
    return null;
  };

  const settingsProblem = (text: string): Response | null => {
    const invalid = (message: string) => problem(422, "TAE8610", [{ path: "", message }]);
    if (new TextEncoder().encode(text).length > SETTINGS_MAX_BYTES) return invalid("over 16 KiB");
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      return invalid("not JSON");
    }
    const record = value as Record<string, unknown>;
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return invalid("not an object");
    }
    if (record.type !== "settings") return invalid('type is not "settings"');
    const version = record.formatVersion;
    if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
      return invalid("bad formatVersion");
    }
    return null;
  };

  return (request, cookie) => {
    const route = `${request.method} ${request.path}`;
    const body = bodyObject(request);
    const csrf = request.headers["x-toyart-csrf"] === "1";
    switch (route) {
      case "POST /api/auth/guest": {
        const name = typeof body.displayName === "string" ? body.displayName : undefined;
        return newSession(201, createAccount({ displayName: name }).id);
      }
      case "POST /api/auth/register": {
        const username = String(body.username ?? "").toLowerCase();
        const password = String(body.password ?? "");
        const failed = credentialProblem(username, password);
        if (failed !== null) return { response: failed };
        const displayName = typeof body.displayName === "string" ? body.displayName : username;
        return newSession(201, createAccount({ username, password, displayName }).id);
      }
      case "POST /api/auth/login": {
        const username = String(body.username ?? "").toLowerCase();
        const account = [...state.accounts.values()].find((a) => a.username === username);
        if (account === undefined || account.password !== body.password) {
          return { response: problem(401, "TAE8601") };
        }
        return newSession(200, account.id);
      }
      case "POST /api/auth/refresh": {
        if (!csrf) return { response: problem(403, "TAE8613") };
        // No cookie: no session to restore (204, as the server answers).
        if (cookie === null) return { response: new Response(null, { status: 204 }) };
        const record = state.refreshTokens.get(cookie);
        const session = record === undefined ? undefined : state.sessions.get(record.sessionId);
        if (record === undefined || session === undefined || session.revoked) {
          return { response: problem(401, "TAE8608"), cookie: null };
        }
        if (record.used) {
          session.revoked = true; // reuse detection revokes the whole session
          return { response: problem(401, "TAE8608"), cookie: null };
        }
        record.used = true;
        return issue(200, record.sessionId);
      }
      case "POST /api/auth/logout": {
        if (!csrf) return { response: problem(403, "TAE8613") };
        const record = cookie === null ? undefined : state.refreshTokens.get(cookie);
        const session = record === undefined ? undefined : state.sessions.get(record.sessionId);
        if (session !== undefined) session.revoked = true;
        return { response: new Response(null, { status: 204 }), cookie: null };
      }
    }
    if (!request.path.startsWith("/api/")) {
      return {
        response: new Response("<!doctype html>", { headers: { "Content-Type": "text/html" } }),
      };
    }
    const account = authorized(request);
    const known = [
      "POST /api/auth/upgrade",
      "GET /api/account",
      "PATCH /api/account",
      "GET /api/account/settings",
      "PUT /api/account/settings",
    ];
    if (!known.includes(route)) return { response: problem(404, "TAE8505") };
    if (account === null) return { response: problem(401, "TAE8606") };
    switch (route) {
      case "POST /api/auth/upgrade": {
        if (account.username !== null) return { response: problem(409, "TAE8609") };
        const username = String(body.username ?? "").toLowerCase();
        const password = String(body.password ?? "");
        const failed = credentialProblem(username, password);
        if (failed !== null) return { response: failed };
        account.username = username;
        account.password = password;
        if (typeof body.displayName === "string") account.displayName = body.displayName;
        return newSession(200, account.id);
      }
      case "GET /api/account":
        return { response: json(200, dto(account)) };
      case "PATCH /api/account":
        if (typeof body.displayName === "string") account.displayName = body.displayName;
        return { response: json(200, dto(account)) };
      case "GET /api/account/settings": {
        const text = state.settings.get(account.id);
        return {
          response: text === undefined ? new Response(null, { status: 204 }) : new Response(text, {
            headers: { "Content-Type": "application/json; charset=utf-8" },
          }),
        };
      }
      default: {
        const text = request.body ?? "";
        const failed = settingsProblem(text);
        if (failed !== null) return { response: failed };
        state.settings.set(account.id, text);
        return { response: new Response(null, { status: 204 }) };
      }
    }
  };
}
