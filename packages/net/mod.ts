/**
 * @toyart/net: the client of the Game server. Since M06: Accounts (guest, register, login,
 * upgrade, logout, session restore through the refresh cookie), authenticated HTTP and the
 * Account's copy of the `settings` document. Later: WebSocket transport, replication,
 * prediction and interpolation (M09).
 *
 * Imports only `@toyart/core`. The access token lives only in memory (never in storage or a URL);
 * the refresh token only in an httpOnly cookie the server sets.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";

/** Package info: name, version and the engine packages it depends on. */
export const netInfo: PackageInfo = {
  name: "@toyart/net",
  version: "0.0.0",
  dependsOn: ["@toyart/core"],
};

export type {
  AccountInfo,
  AccountSettingsApi,
  NetAuth,
  NetClient,
  NetClientOptions,
  NetHttp,
  NetResponse,
} from "./src/net_types.ts";
export { createNetClient } from "./src/net_client.ts";
export { netErrors } from "./src/net_errors.ts";

// Generated wire protocol: message types plus encodeMessage/decodeMessage.
export * from "./src/generated/protocol.g.ts";
