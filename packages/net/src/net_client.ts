/**
 * `createNetClient` (M06 contract §13.1). Until the HTTP client lands, every server call rejects
 * with TAE8001 (server unavailable), which callers already treat as "keep running offline" (S9);
 * `logout` resolves, as it does offline.
 *
 * @module
 */

import { netErrors } from "./net_errors.ts";
import type { AccountInfo, NetClient, NetClientOptions, NetResponse } from "./net_types.ts";

/** The page origin in browsers, or undefined (Deno, workers without a location). */
function pageOrigin(): string | undefined {
  const location = (globalThis as { location?: { origin?: string } }).location;
  return typeof location?.origin === "string" && location.origin !== "null"
    ? location.origin
    : undefined;
}

/**
 * The server origin from `serverUrl` (or the page origin): an absolute http(s) URL without a
 * trailing slash. Throws TAE8006 otherwise.
 */
export function resolveServerUrl(serverUrl: string | undefined): string {
  const candidate = serverUrl ?? pageOrigin();
  if (candidate === undefined) throw netErrors.invalidServerUrl({ serverUrl: null });
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw netErrors.invalidServerUrl({ serverUrl: candidate });
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw netErrors.invalidServerUrl({ serverUrl: candidate });
  }
  return url.href.replace(/\/+$/, "");
}

/** Creates the client of one Game server. Throws TAE8006 for a missing or invalid `serverUrl`. */
export function createNetClient(options: NetClientOptions = {}): NetClient {
  const serverUrl = resolveServerUrl(options.serverUrl);
  const unavailable = <T>(): Promise<T> =>
    Promise.reject(
      netErrors.serverUnavailable({ serverUrl, reason: "the HTTP client is not available yet" }),
    );
  return {
    serverUrl,
    auth: {
      account: null,
      version: 0,
      restore: () => unavailable<AccountInfo | null>(),
      guest: () => unavailable<AccountInfo>(),
      register: () => unavailable<AccountInfo>(),
      login: () => unavailable<AccountInfo>(),
      upgrade: () => unavailable<AccountInfo>(),
      logout: () => Promise.resolve(),
      onChange: () => () => {},
    },
    http: { request: <T>() => unavailable<NetResponse<T>>() },
    accountSettings: {
      get: () => unavailable<string | null>(),
      put: () => unavailable<void>(),
    },
    dispose() {},
  };
}
