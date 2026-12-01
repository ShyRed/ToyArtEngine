/**
 * Where the realtime connection goes (M09 contract §7.2, §4.2): the `/ws` path, the two
 * subprotocols and the ws/wss URL of a Game server.
 *
 * @module
 */

import { pageOrigin } from "../http_client.ts";
import { netErrors } from "../net_errors.ts";
import type { RealtimeEncoding } from "./realtime_types.ts";

/** The path of the realtime endpoint on the Game server. */
export const REALTIME_PATH = "/ws";

/** The subprotocol a client offers for each encoding (exactly one per connection). */
export const REALTIME_SUBPROTOCOLS: Readonly<Record<RealtimeEncoding, string>> = Object.freeze({
  msgpack: "toyart-msgpack",
  json: "toyart-json",
});

/**
 * The ws/wss URL of `/ws` for `serverUrl`: an http(s) origin becomes `ws(s)://host/ws`; a ws/wss
 * URL is used as given. Default: the page origin. TAE8006 for anything else or when there is none.
 */
export function resolveRealtimeUrl(serverUrl: string | undefined): string {
  const candidate = serverUrl ?? pageOrigin();
  if (candidate === undefined) throw netErrors.invalidServerUrl({ serverUrl: null });
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw netErrors.invalidServerUrl({ serverUrl: candidate });
  }
  switch (url.protocol) {
    case "ws:":
    case "wss:":
      return url.href;
    case "http:":
      return `ws://${url.host}${REALTIME_PATH}`;
    case "https:":
      return `wss://${url.host}${REALTIME_PATH}`;
    default:
      throw netErrors.invalidServerUrl({ serverUrl: candidate });
  }
}
