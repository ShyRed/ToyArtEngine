/**
 * `createNetClient` (M06 contract §13.1): composes the sender, the session, the authorized HTTP
 * client, `NetAuth` and the Account settings API for one Game server.
 *
 * @module
 */

import { createAccountSettingsApi } from "./account_settings.ts";
import { createNetAuth } from "./auth.ts";
import { createHttpClient, createSender, pageOrigin } from "./http_client.ts";
import { netErrors } from "./net_errors.ts";
import type { NetClient, NetClientOptions } from "./net_types.ts";
import { createSession } from "./session.ts";
import { createProjectAssetsClient } from "./projects/project_assets.ts";
import { createProjectDocumentsClient } from "./projects/project_documents.ts";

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

/**
 * Creates the client of one Game server. Throws TAE8006 for a missing or invalid `serverUrl`.
 * Nothing is sent until a method is called; `dispose()` drops the listeners and keeps the session
 * on the server.
 */
export function createNetClient(options: NetClientOptions = {}): NetClient {
  const serverUrl = resolveServerUrl(options.serverUrl);
  const fetchFn = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const send = createSender(serverUrl, fetchFn);
  const clock = options.clock;
  const session = clock === undefined ? createSession(send, serverUrl) : createSession(
    send,
    serverUrl,
    clock.wallClock,
    {
      set: (callback, delayMs) => clock.timers.setTimeout(callback, delayMs),
      clear: (handle) => clock.timers.clearTimeout(handle as number),
    },
  );
  const http = createHttpClient(send, session);
  return {
    serverUrl,
    http,
    auth: createNetAuth(send, http, session),
    accountSettings: createAccountSettingsApi(http, () => session.account),
    projectDocuments: (projectId) => createProjectDocumentsClient(http, projectId),
    projectAssets: (projectId) => createProjectAssetsClient(http, projectId, serverUrl),
    dispose() {
      session.dispose();
    },
  };
}
