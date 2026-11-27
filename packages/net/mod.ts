/**
 * @toyart/net: Client side of multiplayer with distributed authority: WebSocket transport,
 * replication, prediction and interpolation.
 *
 * Responsibilities:
 * - WebSocket client and the generated protocol (`src/generated/protocol.g.ts`, MessagePack, JSON
 *   debug mode).
 * - Replication of ECS component data; clients simulate the entities they own and the server
 *   sanity-checks.
 * - Client-side prediction for owned entities, interpolation for remote ones (server tick 20 Hz).
 * - Interest management on the client: subscribe to entities in nearby chunks.
 *
 * Status: stub. See README.md for what this package must not do.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";

/** Placeholder describing this package until real features land. */
export const netInfo: PackageInfo = {
  name: "@toyart/net",
  version: "0.0.0",
  dependsOn: ["@toyart/core", "@toyart/world"],
};

// Generated wire protocol: message types plus encodeMessage/decodeMessage.
export * from "./src/generated/protocol.g.ts";
