/**
 * `@toyart/net/realtime` (M24 §5.2, PERF-21, ADR 0135): the realtime client's implementation,
 * `createRealtimeClient` (WebSocket transport, handshake, heartbeat and clock sync, reconnect and
 * resume, Rooms, Game Actions, guest seats, the network simulator), was in `@toyart/net` until M21.
 *
 * Games never import it eagerly: the engine's client is a deferred one (`@toyart/net`'s
 * `createDeferredRealtimeClient`), which loads this entry when the first connection or join
 * starts. Tools and tests that talk to a Game server directly import `createRealtimeClient` from
 * here. The types (`RealtimeClient`, `RealtimeClientOptions`, ...) stay in `@toyart/net`.
 *
 * @module
 */

export { createRealtimeClient } from "./src/realtime/realtime_client.ts";
