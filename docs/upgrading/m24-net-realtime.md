# Upgrading to M24: `createRealtimeClient` moves to `@toyart/net/realtime`

From: 0.1.0-preview.1 (M21 and earlier). Release page: [0.1.0](0.1.0.md). Changelog:
[Unreleased](../../CHANGELOG.md). Contract: M24 §5.2 of
[m24-runtime-api.md](../architecture/m24-runtime-api.md); decision:
[ADR 0135](../adr/0135-dev-only-and-post-join-code-behind-lazy-entries.md).

## Breaking changes

### `createRealtimeClient` is imported from `@toyart/net/realtime`

The realtime client (WebSocket transport, handshake, heartbeat and clock sync, reconnect and
resume, Rooms, Game Actions, guest seats) was part of every Game's first request, also of
single-player Games that never connect. Its implementation is now the sub-export
`@toyart/net/realtime` (PERF-21):

- `createRealtimeClient` moved from `@toyart/net` to `@toyart/net/realtime`. Its options and the
  `RealtimeClient` it returns are unchanged; every type (`RealtimeClient`,
  `RealtimeClientOptions`, `RealtimeStatus`, ...) stays in `@toyart/net`.
- The engine's own client (`game.room.realtime`) is a **deferred** client from `@toyart/net`
  (`createDeferredRealtimeClient`). It has every `RealtimeClient` member and loads the
  implementation when realtime starts after the first Level, or earlier when a connect or Room
  request (`join`, `quickJoin`, `create`, `list`) starts. Until then it is idle: `status` is
  `"idle"` (`"closed"` after `close()`), there is no Welcome or Room, the clock, traffic stats and
  Component table are empty, and `send`, `sendEntityMessage` and `sendLevelReady` fail with
  TAE8111 as they do while not connected. Listeners added before the load (`on`, `onStatus`,
  `onEvent`, `localPlayers.onChange`, `registerCriticalData`) move to the loaded client.
- `game.room`, `game.actions` and the replication Plugin keep their signatures.

What to change in a Game: only imports of `createRealtimeClient`, which Games use in tools, bots
and tests that talk to a Game server directly.

Before:

```ts
import { createRealtimeClient, type RealtimeClient } from "@toyart/net";
```

After:

```ts
import type { RealtimeClient } from "@toyart/net";
import { createRealtimeClient } from "@toyart/net/realtime";
```

`@toyart/net/realtime` is in the Managed Imports of `client/deno.json` once Client Sync ran for
the new version (`dotnet build`).

Code that keeps a reference to `client.critical` or `client.chunks` of `game.room.realtime`
before the first connection holds the idle client's empty stand-ins: read them again after a
status change (`onStatus`), as the engine's replication Plugin does.

## Data migrations

None. The wire protocol and every document are unchanged.

## Codemods

None. `deno task check` reports each old import as a missing export of `@toyart/net`.
