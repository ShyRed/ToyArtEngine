# M09 Protocol and Rooms

**Status:** done (CI green on PR #19; merged 2026-12-01) · **Depends on:** [M06](m06-server-foundations.md) · **Features:** 28 · [Roadmap](README.md)

## Goal

Two browser tabs join the same Room and see each other's characters move smoothly. Messages come from
the shared schema, travel as MessagePack over WebSockets, each client simulates the Entities it owns and
the server validates their updates. Single-player runs as a one-Player Room on the same code path.

## Why now

Distributed Authority shapes how Components replicate, how prediction works and what the server stores.
Starting it after the server foundations and before procedural and Open World work keeps those later
systems honest about ownership and bandwidth from the start.

## Scope

| Area          | Feature IDs                                                            | Notes                                                                                                                                                                           |
| ------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wire protocol | NET-01, NET-03, NET-04, NET-21, QA-06, SEC-03                          | WebSocket transport (5 s heartbeat), MessagePack both sides, JSON debug mode, versioning, round-trip tests, decode limits; extends the M00 DSL with arrays, enums, nested types |
| Sessions      | NET-05, NET-06, NET-15, SRV-04, SRV-06, SRV-29, SEC-13, UI-17          | Token handshake, Rooms with join codes, reconnect (60 s grace), WebSocket endpoint, Room manager, single-player mode, origin checks, connection screens                         |
| Replication   | NET-08, NET-10, NET-12, NET-13, NET-14, NET-18, SRV-05, SRV-27, SRV-34 | Ownership, delta Snapshots (1 mm quantization), prediction, 100 ms interpolation, clock sync, 20 Hz tick, Entity store, opaque Components                                       |
| Validation    | SRV-17, SEC-07                                                         | Max speed / teleport checks; updates for non-owned Entities dropped and logged                                                                                                  |
| Tooling       | NET-20, NET-30, DEV-22                                                 | Diagnostics overlay + latency/loss simulation, headless Deno client, `deno task dev --clients N`                                                                                |

## Deliverables

The binding design is the [M09 runtime API contract](../architecture/m09-runtime-api.md) with
ADRs 0068–0071; the guide for Game Developers is [docs/multiplayer.md](../multiplayer.md).

- Protocol: the DSL in `protocol/dsl.ts` with arrays, enums and nested structs; every message in
  `protocol/schema.ts` at one `protocolVersion`; `protocol/protocol.lock.json`, so codegen refuses
  a breaking change at the same version (TAE8201); `deno task codegen` writes
  `packages/net/src/generated/protocol.g.ts`, `server/src/ToyArtEngine.Protocol/Generated/Protocol.g.cs`
  and the QA-06 fixtures in `schemas/fixtures/protocol/messages.json`; hand-written quantization
  vectors in `schemas/fixtures/net-quantization.json`
  ([ADR 0068](../adr/0068-typed-messagepack-codec-and-a-protocol-lock.md)).
- Wire codec: an in-repo, typed MessagePack writer and reader in `packages/net/src/wire/` whose
  bytes match MessagePack-CSharp, with byte, depth and per-field limits; a second generated codec
  for the JSON debug mode (`toyart-json` subprotocol); `@msgpack/msgpack` no longer carries the
  protocol (ADR 0010's TS codec is superseded by ADR 0068).
- `@toyart/net` realtime client (`packages/net/src/realtime/`): `createRealtimeClient` over one
  WebSocket at `/ws` with the `Hello` handshake, 5 s heartbeat, clock sync, reconnect with backoff
  and Resume Tokens, Room requests, coalescing of Owned Updates under backpressure, traffic stats
  and the latency/jitter/loss simulator; runs headless in Deno; `NetAuth.guest({ persistent: false })`
  for tab-scoped guests; the in-memory fake Room server and fake WebSocket under
  `packages/net/src/testing/fake_realtime_*.ts`
  ([ADR 0069](../adr/0069-realtime-connections-handshake-and-resume.md)).
- `@toyart/net` replication (`packages/net/src/replication/`): the `net` Plugin (`net.clock`,
  `net.receive`, `net.interpolate`, `net.correct`, `net.send`), `netEntity`/`netRemote`, Remote
  Copies (reported Prefab or a clone of the local Player Character, local-only Components stripped,
  a kinematic capsule), opaque Component blobs up to 4 KB, Correction smoothing, 100 ms
  interpolation with extrapolation up to 250 ms, and the Tick render time that places each Tick of
  a Frame on the followed server clock (`tick_render_time.ts`)
  ([ADR 0071](../adr/0071-replication-quantized-transforms-and-opaque-components.md)).
  `@toyart/net` now imports `@toyart/core` and `@toyart/world`.
- Server (`ToyArtEngine.Server`): `GET /ws` with the origin allowlist, connections with a send
  queue, rate limits and close deadlines, the handshake and resume registry (`Realtime/`); the
  Room manager, one tick loop per Room on absolute deadlines, the Entity store, delta Snapshots
  without acks, sanity checks and ownership validation (`Rooms/`); `ToyArt:Realtime` options
  including `Mode = SinglePlayer`; non-persistent guests on `POST /api/auth/guest`
  ([ADR 0070](../adr/0070-rooms-tick-on-one-thread-and-send-deltas-without-acks.md)). The Server
  NuGet package now depends on `ToyArtEngine.Protocol`.
- A minimal Player spawn on join: the server creates the Player Character record (Net Id, Owner,
  no position) and the Owner's first Owned Update places it (groundwork for NET-27, completed in M10).
- `@toyart/engine`: `game.room` (`GameRoom`: status, Room, join methods, the realtime client),
  the `multiplayer` options in `defineProject` and `createGame`, auto-join when a Game server
  answered, rejoin after a lost resume, `#join=CODE` and `#tab-guest` in development builds, five
  replaceable connection Screens (`engine.net.*`), the F3 net rows, the F2 Network panel
  (simulation, JSON toggle, bytes/s per message type, Drop connection) and `__toyart.room`.
- Tooling: `deno task dev --clients N` (`tools/dev/dev.ts`, DevHost started through Deno, N tabs
  on the platformer course, TAE9708); the `/ws` step of `deno task server:smoke`
  (`tools/server/realtime_smoke.ts`); the template Game auto-joins a Room in
  `deno task template:smoke`.
- Apps: the sandbox Plugin `sandboxMultiplayer` with the replicated Game Component `toyBadge`;
  the demo replicates its wind-up Player Prefab and strips `fallRespawn` and `styleAnchor`; the
  template client declares `multiplayer` with a comment.
- Tests: the exit-criteria tests of contract §15.1, 18 new xUnit test classes under
  `server/tests/ToyArtEngine.Server.Tests/Realtime/` plus `Protocol/ProtocolFixtureTests.cs` and
  `QuantizationTests.cs`, the e2e file `rooms.e2e.ts` (with `rooms_page.ts`,
  `rooms_network_panel.ts` and the unit-tested judge `rooms_jitter.ts`) in a new CI shard `rooms`,
  and `offline_noop_test.ts` in `test:alloc`.
- Docs: `docs/multiplayer.md`, TAE81xx, TAE8201, TAE89xx and TAE9708 in `docs/errors.md`, the
  CONTEXT.md terms (Join Code, Resume Token, Owned Update, Correction, Remote Copy, Net Id,
  Realtime Connection), the overview's Realtime and Rooms modules and replication data flow,
  feature notes in `docs/features.md`, package READMEs, the template's README and AGENTS.md.

## Exit criteria

- QA-06: every message type encodes in TS and decodes in C# and back, using generated fixtures.
- `deno task dev --clients 2` opens two tabs with separate guests in one Room; each sees the other move with
  no visible jitter at 20 Hz; with simulated 150 ms RTT and 2 % loss the own character still responds on
  the next frame.
- Integration tests: updates for a non-owned Entity are dropped and logged; a teleport beyond the configured
  distance is corrected; an oversized or too-deep message is rejected before game code; a foreign `Origin`
  is refused.
- Closing a socket triggers reconnect with backoff and resumes within the 60 s grace window.
- A protocol version mismatch shows the version screen with a reload button.
- A Game-defined Component with no C# type replicates to the other client as an opaque blob (<= 4 KB).
- A headless `@toyart/net` client in `deno test` joins a Room and receives Snapshots.

## Demo

Two tabs side by side in the platformer course, the diagnostics overlay showing RTT and bytes/s; toggle
latency simulation and the JSON debug mode live.

## Feature status

From the [M09 runtime API contract](../architecture/m09-runtime-api.md), confirmed against the
code and tests at integration (deviations are Implementation notes in the contract, the
integration ones in §16.6). Deferred parts follow contract §17.

| Feature | Status                                                                                                                                                   |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NET-01  | Implemented (one WebSocket at `/ws`, one message per frame, 5 s heartbeat, send queue; Owned Updates coalesce under backpressure; `transport.ts`)        |
| NET-03  | Implemented (generated typed writer/reader in `packages/net/src/wire/`, byte-identical to MessagePack-CSharp source-generated formatters; ADR 0068)      |
| NET-04  | Implemented (`toyart-json` subprotocol, switched live in the F2 Network panel; allowed in Development by default, `AllowJsonDebug`)                      |
| NET-21  | Implemented (`protocolVersion` + `protocol/protocol.lock.json`; TAE8201 on a breaking change at the same version; the handshake compares versions only)  |
| QA-06   | Implemented (`protocol_fixtures_test.ts` and `ProtocolFixtureTests.cs` on the generated fixtures; `codegen:check`)                                       |
| SEC-03  | Implemented (64 KB per message, depth 12, schema field limits before any Room; `DecodeLimitTests`); the C# decoder checks `maxItems` after reading items |
| NET-05  | Implemented (`Hello` with the Access Token, `Welcome` or `Refused`; `handshake_test.ts`, `HandshakeTests`)                                               |
| NET-06  | Implemented (create, list, join by Room id or 4-character Join Code, quick join, leave; `rooms_test.ts`, `RoomManagerTests`)                             |
| NET-15  | Implemented (backoff 1, 2, 4, 8, 16 s then every 30 s; single-use Resume Tokens, 60 s grace window, full Snapshot after resume)                          |
| SRV-04  | Implemented (`Realtime/`: endpoint, connections, send queue, Snapshot skipping under backpressure, slow consumer TAE8914)                                |
| SRV-06  | Implemented (`RoomManager`: limits, Account Room limit, empty-Room timeout 60 s, listing)                                                                |
| SRV-29  | Partial (`ToyArt:Realtime:Mode = SinglePlayer`: private one-Player Rooms, listing and Join Codes refused; Saves with M10)                                |
| SEC-13  | Implemented (`Origin` of `/ws` checked against the request's own origin and `AllowedOrigins`, TAE8901; `OriginTests`)                                    |
| UI-17   | Implemented (connecting, reconnecting, Room full, version mismatch with Reload, kicked; replaceable through `multiplayer.screens`)                       |
| NET-08  | Partial (each client owns its Player Character; Ownership Transfer and client-spawned Entities with M10)                                                 |
| NET-10  | Implemented (typed `transform` as Chunk Key + Chunk-local mm and smallest-three rotation; other Components as opaque blobs; delta Snapshots; ADR 0071)   |
| NET-12  | Implemented (the Owner simulates at once; Corrections snap beyond 2 m, otherwise spread over 100 ms; no input replay, as the server does not simulate)   |
| NET-13  | Implemented (Remote Copies at server time − 100 ms, extrapolation up to 250 ms, then hold; `interpolation_test.ts`, `tick_render_time_test.ts`)          |
| NET-14  | Implemented (filtered RTT and offset from Pings; the Frame's server time follows the estimate; `clock_sync_test.ts`)                                     |
| NET-18  | Implemented (20 Hz Rooms that validate and store; clients render at display rate)                                                                        |
| SRV-05  | Implemented (one tick loop task per Room on absolute deadlines, `TickSchedule`; `TickLoopTests`); Open Worlds later                                      |
| SRV-27  | Implemented (plain-data Entity store; transform and velocity typed, everything else opaque; no physics on the server)                                    |
| SRV-34  | Partial (opaque blobs up to 4 KB stored and replicated, 64 per Entity; persisting them with Saves in M10)                                                |
| SRV-17  | Partial (max speed, teleport distance and altitude with a Correction, TAE8907; allowed Components and the Critical terrain height later)                 |
| SEC-07  | Implemented (updates for non-owned Entities dropped and logged, TAE8906, with a metric; `OwnershipValidationTests`)                                      |
| NET-20  | Implemented (F3 rows `net`, `rtt`, `bandwidth`, `loss`; F2 Network panel with the simulator, JSON toggle and bytes/s per message type)                   |
| NET-30  | Implemented (`createRealtimeClient` in Deno; `headless_client_test.ts` and two headless clients in `rooms.e2e.ts`)                                       |
| DEV-22  | Partial (`deno task dev --clients N` with tab-scoped guests in the engine repository; generated Games later, contract §17)                               |

Other features this milestone touches: NET-02 (the DSL gained arrays, enums and nested structs),
NET-27 (Player Character record on join, groundwork), DEV-08 (the network rows of the overlay)
and QA-11 (`server:smoke` also joins a Room over `/ws` against the AOT binary).

## Dependencies

M06 (hosting, auth tokens, rate limits). M02 (controllers to predict), M04 (serialization, stable IDs).

## Verification record

Local runs at the final state after review fixes (Windows 11, Deno 2.9.5, .NET SDK 11.0.100,
Playwright Chromium with SwiftShader); the CI record follows the table.

| Command                                        | Result                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TOYART_E2E=1 deno task verify`                | Pass: format check, lint, check, 3,423 TS tests, `test:alloc`, `codegen:check`, build, `check:bundle`, e2e; C# format check, build, 624 tests                                                                                                                                                                             |
| `TOYART_E2E=1 deno task e2e`                   | All 20 e2e files passed, `rooms.e2e.ts` included (about 20 s locally after the DevHost build)                                                                                                                                                                                                                             |
| `deno task check:bundle`                       | Pass: eager chunks 321.2 kB (sandbox) and 310.6 kB (demo) gzip                                                                                                                                                                                                                                                            |
| `dotnet pack -c Release -o artifacts/packages` | Passed (`ToyArtEngine.Server`, `.Protocol`, `.Client`, template)                                                                                                                                                                                                                                                          |
| `deno task template:smoke --mode run`          | Passed in 33 s: auto-join of a Room, F1 round trip, no console errors. The first run failed: the dev server optimized Rapier, the post-processing nodes and Preact late and reloaded the page (a 504 at the first load, the editor closed on the first F1); `toyartVite()` now pre-bundles the engine's lazy dependencies |
| `deno task template:smoke --mode aot`          | Not run locally (no Visual Studio C++ tools); left to the CI `template-aot` job                                                                                                                                                                                                                                           |

### Exit criteria and their tests

| Exit criterion                                                                      | Tests                                                                                                                                                             |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| QA-06: every message encodes in TS and decodes in C# and back                       | `protocol_fixtures_test.ts`, `ProtocolFixtureTests.cs` on `schemas/fixtures/protocol/messages.json`; `codegen:check` keeps the fixtures current                   |
| `--clients 2`: separate guests in one Room, each sees the other move without jitter | `rooms.e2e.ts` step 1 (two `#tab-guest` pages of one context: same `roomId`, different `playerId`; judged by `rooms_jitter.ts`); `tools/dev/dev_test.ts`          |
| With 150 ms RTT and 2 % loss the own character responds on the next frame           | `rooms.e2e.ts` until M24; now `test_room_rooms_test.ts` (`createTestRoom`, 120 ms and 5 % loss: x changes in the first Tick of the input)                         |
| Non-owned updates dropped and logged; teleport corrected; limits; foreign Origin    | xUnit `OwnershipValidationTests` (TAE8906), `SanityCheckTests` (teleport and speed), `DecodeLimitTests` (1009 TAE8904, 1008 TAE8905), `OriginTests` (TAE8901)     |
| Closing a socket reconnects with backoff and resumes within the grace window        | `reconnect_test.ts`; xUnit `ResumeTests`; `rooms.e2e.ts` `dropConnection()` (same `playerId` and Room; the 5 s budget moved to `create_test_room_test.ts` in M24) |
| A protocol version mismatch shows the version screen with a reload button           | `rooms.e2e.ts` (`context.routeWebSocket` answers `Refused{ versionMismatch }`); xUnit `HandshakeTests` (version 999, TAE8902)                                     |
| A Game-defined Component with no C# type replicates as an opaque blob (≤ 4 KB)      | `rooms.e2e.ts` (`toyBadge` on A appears on B's copy); xUnit `ComponentBlobTests` (4096 bytes forwarded identically, 4097 rejected, TAE8912)                       |
| A headless `@toyart/net` client in `deno test` joins a Room and receives Snapshots  | `headless_client_test.ts` (fake Room server, ≥ 3 Snapshots); two headless clients in `rooms.e2e.ts` against the DevHost                                           |

The two tabs of the `--clients` criterion are pages of one browser context opened at
`/?level=platformerCourse&quality=low&renderer=webgl2#tab-guest` (contract §15.3 Implementation
notes), not two contexts at `/#tab-guest` as §12 and §15.1 first wrote.

CI record: PR #19, 27 checks green, longest job 5m47s. The first run found two problems, both
fixed on the branch: the DevHost's Native AOT publish reached MessagePack's reflection-based
resolvers (the generated codec now calls its formatters directly; the DevHost suppresses
MessagePack's two summary warnings), and a doc comment broke the client import-map test. Three
e2e jobs failed while installing Ubuntu packages for Playwright and passed on rerun. The `rooms`
shard passed on Linux on the first run.

## Open issues

- The `rooms.e2e.ts` smoothness thresholds (3× the median Tick step, 300 ms warm-up, judged up to
  key release plus 100 ms) are tuned on Windows only; the Linux SwiftShader CI shard `rooms` is
  their first real test.
- `SERVER_CLOCK_FOLLOW = 0.1` and `SERVER_CLOCK_SNAP_MS = 250` (`tick_render_time.ts`) are tuned
  values; prediction smoothing against the platformer feel was not checked with Input Recordings.
- `packages/engine/src/net/realtime_token.ts` wraps `fetch` to read the Access Token because
  `@toyart/net` has no `NetAuth.accessToken()`; adding it would remove the wrapper.
- `packages/engine/src/net/game_room.ts` is about 425 lines, over the ~300-line guideline.
- The C# decoder builds whole arrays before checking `maxItems`; only `MaxMessageBytes` bounds it
  (about 65,000 empty items). A generated count check before reading items is open.
- An Account whose Player is in the grace window can open another Room, so repeated
  create/disconnect/reconnect can hold several Rooms, each up to the grace window, limited only by
  the connection and handshake rate limits.
- An invalid Snapshot is logged once per member per Tick without a rate limit (unreachable while
  Components per Entity are capped at 64).
- Room switches: a Game that joins a Room of another Level without loading it stays unplaced until
  it reports that Room's Level (contract §8.1). Client-side guards (skip Owned Updates while a join
  is pending; ignore a `RoomJoined` whose request id is not the latest) are not added; a
  superseded join gets no answer and times out on the client; one Snapshot built just before a
  reservation can still be enqueued after it.
- The resync after a tab was hidden for more than 2 s reconnects through `dropConnection()`, so a
  Screen bound to `lastError` or "reconnecting" may flash briefly.
- An Owned Update merged after more than 1 MB of backpressure can exceed the per-update byte
  budget; the server then closes the connection with 1009.
- `RoomRefusalReason.busy` is never sent; switching Rooms sends no `RoomLeft`; full Snapshots
  repeat the whole Component name table (contract Implementation notes).
- `packages/net/src/testing/fake_routes.ts` ignores `persistent: false`; the server side of
  tab-scoped guests is covered by the C# `GuestNonPersistentTests` only.
- No marker is drawn above the Player Character for `toyBadge` (optional in the contract).

## Risks / open questions

Resolved by the contract and its ADRs:

- Codec and versioning: a generated, typed MessagePack codec on both sides, checked byte for byte
  by the QA-06 fixtures, and a protocol lock that refuses breaking changes at the same version
  ([ADR 0068](../adr/0068-typed-messagepack-codec-and-a-protocol-lock.md)).
- MessagePack-CSharp source generation under Native AOT: kept, and `server:smoke` now joins a
  Room over `/ws` against the AOT binary (ADR 0068, contract §15.3).
- Token handling and reconnects: the Access Token travels only in `Hello`, never in the URL;
  single-use Resume Tokens within a 60 s grace window
  ([ADR 0069](../adr/0069-realtime-connections-handshake-and-resume.md)).
- Server threading and Snapshot reliability: one tick loop per Room on absolute deadlines, delta
  Snapshots against the last enqueued state without acks on the ordered transport
  ([ADR 0070](../adr/0070-rooms-tick-on-one-thread-and-send-deltas-without-acks.md)).
- Float64 World Positions vs quantized Chunk-local encoding: one encoder, Chunk Key plus
  Chunk-local millimetres, `y` absolute, smallest-three rotations; Game Components travel as
  opaque blobs ([ADR 0071](../adr/0071-replication-quantized-transforms-and-opaque-components.md)).
- Windows timer resolution at 50 ms periods: absolute deadlines and `serverTimeMs` in every
  Snapshot keep interpolation smooth (contract §16.5).

Still open:

- Prediction correction smoothing must not fight the platformer feel knobs: Corrections occur only
  on failed checks and `correction_test.ts` covers the mechanics, but no Input Recording checks
  the feel.
- The `rooms` e2e shard's TUNED thresholds on Linux CI (see Open issues).

## Related ADRs

[0008](../adr/0008-distributed-authority-multiplayer.md), [0010](../adr/0010-schema-first-messagepack-protocol.md),
[0020](../adr/0020-multiplayer-scale-and-tick-model.md), [0021](../adr/0021-server-always-present-and-csharp-rule-handlers.md),
[0068](../adr/0068-typed-messagepack-codec-and-a-protocol-lock.md),
[0069](../adr/0069-realtime-connections-handshake-and-resume.md),
[0070](../adr/0070-rooms-tick-on-one-thread-and-send-deltas-without-acks.md),
[0071](../adr/0071-replication-quantized-transforms-and-opaque-components.md)
