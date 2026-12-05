# M09 runtime API contract

- Status: accepted for implementation; **binding for M09** (milestone [M09 Protocol and Rooms](../roadmap/m09-protocol-and-rooms.md)). Where it disagrees with the M01–M08 contracts, this document wins.
- Date: 2026-12-01
- Toolchain: Deno 2.9.5 (TypeScript 6.0.3), Vite 8.3.8, three 0.187.0, Preact 11.2.0, Playwright 1.63.0, .NET SDK 11.0.100, MessagePack-CSharp 3.1.12. No new npm or NuGet package.

Several engineers implement M09 against this document **in parallel**. It fixes the protocol DSL,
every message, the wire codec, the realtime client, replication, the engine seams, the server
endpoint, Rooms, the Entity store, validation, error codes, tasks and test locations of M09. The
M01–M08 contracts stay binding for everything this document does not change. Terms follow
[CONTEXT.md](../../CONTEXT.md) exactly; the terms M09 adds are listed in §16.4.

Approach in one paragraph: **every message is defined once in `protocol/schema.ts`, and codegen
writes a byte-exact codec for both languages.** A client opens one WebSocket at `/ws`, sends
`Hello` with its Access Token, and gets a Player id and a Resume Token. It creates, joins or
quick-joins a **Room** (one running Level). The server runs each Room on its own 20 Hz tick loop,
keeps a plain-data Entity store, and sends each connection delta **Snapshots** against what it last
sent (the transport is ordered and reliable, so no acks). Each client simulates the Entities it
owns (its Player Character) at once and sends **owned updates** at the server's rate; the server
drops updates for Entities the sender does not own and corrects implausible ones. Other clients
**interpolate** remote copies 100 ms behind the estimated server clock. Single-player is the same
code path with a private one-Player Room. Development tools add a network diagnostics overlay, a
latency/jitter/loss simulator, a JSON debug encoding and `deno task dev --clients N`.

How to read the signatures (same rules as M01–M08):

- Code blocks are the **public contract**. Implementations may add private helpers but must not
  add, rename or change public members, options, messages, tasks or error codes without updating
  this document.
- MUST, MUST NOT and "fails with TAEnnnn" are binding, and each one has a test (§15).
- Numbers marked **TUNED** are chosen here and live in one named constant.
- A type written as "the type of `game.x`" is the exported type that `@toyart/engine` already uses
  for that member.

## Contents

0. Decisions at a glance
1. Invariants
2. Packages and file layout
3. Protocol DSL, codegen, versioning and fixtures (NET-02, NET-21, QA-06)
4. Wire codec, JSON debug mode and limits (NET-03, NET-04, SEC-03)
5. Messages (`protocol/schema.ts`)
6. Quantization (NET-10)
7. Realtime client: transport, handshake, heartbeat, clock, reconnect, simulation (NET-01, NET-05, NET-14, NET-15, NET-20 simulation, NET-30)
8. Rooms and single-player (NET-06, SRV-06, SRV-29)
9. Server: endpoint, connections, tick loop, Entity store, validation (SRV-04, SEC-13, SRV-05, NET-18, SRV-27, SRV-34, SRV-17, SEC-07, SEC-04)
10. Client replication (NET-08, NET-10, NET-12, NET-13)
11. Engine: `game.room`, multiplayer options, connection screens, diagnostics, automation (UI-17, NET-20)
12. Tab-scoped guests and `deno task dev --clients N` (DEV-22)
13. Errors
14. Logging and metrics
15. Tests and CI
16. Streams, ADRs, doc updates, terms, risks
17. Deferred to later milestones

---

## 0. Decisions at a glance

| Question         | Decision                                                                                                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Codec            | Generated, typed MessagePack writer/reader in TS (in-repo, `packages/net/src/wire/`); MessagePack-CSharp source-generated formatters + a generated envelope codec in C# (ADR 0068)   |
| Versioning       | `protocolVersion` integer in `schema.ts` + `protocol/protocol.lock.json`; codegen fails on a breaking change at the same version (TAE8201); handshake compares versions only         |
| JSON debug mode  | A second generated codec (named fields, enum names, base64 bytes) chosen per connection by subprotocol; server allows it in Development by default                                   |
| Transport        | One WebSocket at `/ws`, one message per frame, `Hello` first (token never in the URL), Resume Tokens, origin allowlist (ADR 0069)                                                    |
| Reconnect        | 1, 2, 4, 8, 16 s then every 30 s; resume within the 60 s grace window; full Snapshot after resume                                                                                    |
| Loss simulation  | Delay, not drop: a "lost" message arrives 200 ms late and holds back later ones (TCP behaviour)                                                                                      |
| Rooms            | Create / list / join by Room id or Join Code / quick join; one Room = one Level; seats counted in Players; empty Rooms close after 60 s                                              |
| Single-player    | `ToyArt:Realtime:Mode = SinglePlayer`: create and quick join make a private one-Player Room; listing and joining by code are refused; same client code                               |
| Server threading | One tick loop task per Room with an inbox; Room state single-threaded; absolute deadlines (ADR 0070)                                                                                 |
| Snapshots        | Per connection delta against the last enqueued state; full on join/resume; skipped (not dropped) under backpressure; no acks                                                         |
| Positions        | Chunk Key + Chunk-local mm (int32), `y` absolute mm; rotation smallest-three 3×10 bits in a uint32; velocity mm/s (ADR 0071)                                                         |
| Components       | `transform` typed; everything else in `multiplayer.replicate` (default `characterState`) is an opaque blob ≤ 4 KB keyed by a per-Room name table                                     |
| Player spawn     | Server creates the Player Character record on join (net id, Owner, no position); the Owner's first owned update places it                                                            |
| Remote copies    | `spawnRemote` hook; default: the reported Prefab, else a clone of the local Player Character, with local-only Components stripped and the controller replaced by a kinematic capsule |
| Validation       | Non-owned updates dropped and logged (TAE8906); speed and teleport checks send a Correction with the last accepted state (TAE8907)                                                   |
| Prediction       | Owner simulates at once (no input replay: the server does not simulate); Corrections snap beyond 2 m, otherwise spread over 100 ms through the physics teleport                      |
| Interpolation    | Remote copies at estimated server time − 100 ms; extrapolation by velocity up to 250 ms, then hold                                                                                   |
| Engine surface   | `game.room` (status, Room, join methods, the realtime client); `multiplayer` options in `defineProject` and `createGame`; auto-join when a Game server answered                      |
| Connection UI    | Five default, replaceable Screens: connecting, reconnecting, Room full, version mismatch (reload), kicked                                                                            |
| Dev tooling      | F3 overlay net rows; F2 "Network" panel (simulation, JSON toggle, bytes/s per type); `deno task dev --clients N` with tab-scoped guests                                              |
| Headless         | `createRealtimeClient` runs in Deno (global `WebSocket`); unit tests use an in-memory fake Room server; e2e runs headless clients against the DevHost                                |

### 0.1 Checks the design rests on

- **MessagePack-CSharp writes integers in the smallest form by value** (`Write(int 1234)` →
  `0xCD 0x04 0xD2`, already pinned by `ProtocolRoundTripTests`), floats by declared width, strings
  as fixstr/str8/str16/str32 and `byte[]` as bin8/16/32. The TS writer mirrors exactly these rules.
- **MessagePack-CSharp array formatters skip extra trailing elements and leave missing ones at their
  defaults** in source-generated `[MessagePackObject]` types; this is what makes appended fields
  compatible both ways. The C# fixture test includes a "short" and a "long" array case per stream A.
- **`MessagePackSecurity.UntrustedData.WithMaximumObjectGraphDepth(n)`** limits nesting in C#.
- **ASP.NET Core TestServer supports WebSockets** (`server.CreateWebSocketClient()`), so the Room
  integration tests run in-process in xUnit.
- **Playwright 1.63 has `page.routeWebSocket`**, so the version-mismatch e2e mocks the server's
  `Refused` without a test hook in the Game.

### 0.2 Considered and not adopted

- `@msgpack/msgpack` for the protocol (byte drift, no depth limit; ADR 0068).
- Snapshot acks and baseline windows (not needed on an ordered transport; ADR 0070).
- Server-side simulation or input replay for reconciliation (ADR 0008: the Owner simulates).
- Interest Management in Rooms (NET-11, M13): a Room sends every Entity to every Player.
- Ownership Transfer, delegated simulation, Game Actions (M10).

---

## 1. Invariants

1. Every byte on the realtime connection is produced and consumed by generated code; nothing
   hand-writes a message.
2. The Access Token is never in a URL, a log line or storage (M06 S2 stays true for `/ws`). Resume
   Tokens are never logged.
3. The server decodes every client message with the byte limit, the depth limit and the schema's
   field limits **before** a Room or any Game code sees it (SEC-03).
4. A Room's state is changed only by its own tick loop (ADR 0070).
5. Each replicated Entity has exactly one Owner: a Player id (≥ 1) or the server (0). Only the
   Owner's updates are applied; others are dropped and logged (SEC-07).
6. The server never simulates physics; it validates and stores (SRV-27).
7. Net Systems in Tick phases read time only through the `netTime` Resource, which a frame-phase
   System fills once per Frame (`toyart/no-nondeterminism-in-tick` stays clean).
8. With no realtime connection (offline, `mode: "off"`, a headless Game without a server), the net
   Systems return at once and allocate nothing; Input Recordings, `test:alloc` and every M01–M08 e2e
   run unchanged.
9. `netEntity` and `netRemote` are `authored: false, persist: false`: never saved in a Level, a
   Prefab, a Save or a World dump.

---

## 2. Packages and file layout

| Path                                                       | Owner (§16.1) | Content                                                                        |
| ---------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------ |
| `protocol/dsl.ts`                                          | A             | DSL types and builders (§3.1)                                                  |
| `protocol/schema.ts`                                       | A             | `protocolVersion`, enums, structs, messages (§5)                               |
| `protocol/codegen.ts`, `protocol/codegen/*.ts`             | A             | Entry point; `ts_codegen.ts`, `cs_codegen.ts`, `fixtures.ts`, `lock.ts`        |
| `protocol/protocol.lock.json`                              | A (generated) | Shipped layout at `protocolVersion` (§3.3)                                     |
| `schemas/fixtures/protocol/messages.json`                  | A (generated) | QA-06 fixtures (§3.4)                                                          |
| `schemas/fixtures/net-quantization.json`                   | A             | Quantization vectors (§6), hand-written                                        |
| `packages/net/src/wire/*.ts`                               | A             | `MessagePackWriter`, `MessagePackReader`, `WireLimits`, value codec (§4)       |
| `packages/net/src/generated/protocol.g.ts`                 | A (generated) | Types, ids, codecs, validators (§3.2)                                          |
| `packages/net/src/replication/quantize.ts`                 | A             | §6 (TS)                                                                        |
| `server/src/ToyArtEngine.Protocol/Generated/Protocol.g.cs` | A (generated) | Types, ids, envelope codec, JSON codec, validators                             |
| `server/src/ToyArtEngine.Protocol/Quantization.cs`         | A             | §6 (C#)                                                                        |
| `packages/net/src/realtime/*.ts`                           | C1            | Realtime client (§7, §8 client side)                                           |
| `packages/net/src/auth.ts`, `session.ts`                   | C1            | `guest({ persistent: false })` (§12)                                           |
| `packages/net/src/testing/fake_realtime_*.ts`              | C1            | In-memory fake Room server and fake WebSocket (§15)                            |
| `packages/net/mod.ts`                                      | C1            | Exports; re-exports `src/replication/exports.ts`                               |
| `packages/net/src/replication/*.ts` (except quantize)      | C2            | §10                                                                            |
| `server/src/ToyArtEngine.Server/Realtime/`                 | B             | Endpoint, origin policy, connections, handshake, resume registry (§9.1–§9.3)   |
| `server/src/ToyArtEngine.Server/Rooms/`                    | B             | Room manager, Room, tick loop, Entity store, Snapshots, sanity checks (§8, §9) |
| `server/src/ToyArtEngine.Server/Configuration/*`           | B             | `ToyArtOptions.Realtime` (§9.4) and validation                                 |
| `server/src/ToyArtEngine.Server/Auth/*`                    | B             | Non-persistent guests (§12)                                                    |
| `server/tests/ToyArtEngine.Server.Tests/Realtime/`         | B             | Integration tests (§15)                                                        |
| `tools/server/aot_smoke.ts`                                | B             | AOT smoke also joins a Room over `/ws`                                         |
| `packages/engine/src/net/realtime_*.ts`, `game_room.ts`    | D             | §11                                                                            |
| `packages/engine/src/net/connection_screens.ts`            | D             | UI-17                                                                          |
| `packages/engine/src/dev/*`                                | D             | Overlay rows, Network panel                                                    |
| `packages/ui/strings/*.strings.json`                       | D             | `engine.net.*` keys                                                            |
| `tools/dev/dev.ts`, root `deno.json` `dev` task            | D             | DEV-22                                                                         |
| `apps/sandbox`, `apps/demo`, template client               | D             | `multiplayer` config, replicated sample Component, e2e, CI shard               |
| `docs/**`, `CONTEXT.md`, package READMEs                   | E             | §16.3                                                                          |

`@toyart/net` imports `@toyart/core` and `@toyart/world` (replication spawns Prefabs) and nothing
else; it never imports physics, render, ui or engine. The engine wires physics (Correction
smoothing), ui (Screens) and the Player Character lookup through the options of §10.

Implementation note (A): besides the files of §2, stream A added private helpers inside its own
folders: `protocol/codegen/model.ts` (the resolved schema model, DSL validation, canonical types,
schema hash), `protocol/codegen/codegen_errors.ts` (TAE8201), `protocol/codegen/cs_shared.ts`,
`cs_validation_codegen.ts` and `cs_json_codegen.ts` (the C# generator split along its sections,
DEV-06), `packages/net/src/wire/wire_path.ts` (TAE8107 with field paths), `base64.ts` and
`protocol_runtime.ts` (helpers the generated TS calls; not exported from `mod.ts`).

Implementation note (A): `protocol/codegen/ts_codegen.ts` is one generator class of about 690
lines (the DEV-06 "one cohesive class" exception, ~700); split it along its section dividers
before it grows.

Implementation note (A): per the stream A task, A edited `packages/net/mod.ts` (owned by C1 from
now on): it exports the generated protocol, the wire API (`MessagePackWriter`,
`MessagePackReader`, the `MessagePackType` union `peekType()` returns, `WireLimits`,
`CLIENT_DECODE_LIMITS`, `encodeValue`, `decodeValue`), the §7.1 realtime types (skeleton in
`src/realtime/realtime_types.ts`), `realtimeErrors`, and `export * from
"./src/replication/exports.ts"` (currently only the quantize functions and constants).
`netInfo.dependsOn` is unchanged: nothing of stream A imports `@toyart/world`.

Implementation note (A): `server/tests/ToyArtEngine.Server.Tests/ToyArtEngine.Server.Tests.csproj`
(no listed owner) now links `schemas/fixtures/protocol/messages.json` and
`schemas/fixtures/net-quantization.json` to `TestData/`, like `chunk-keys.json`.
`server/src/ToyArtEngine.Protocol/ToyArtEngine.Protocol.csproj` compiles `Quantization.cs`
explicitly (`EnableDefaultCompileItems` stays false).

Implementation note (A): `deno.json` codegen tasks are unchanged (their permissions suffice; the
lock and fixtures are written by the same `protocol/codegen.ts`). `@msgpack/msgpack` stays in
the import map (`@toyart/assets` binary documents use it); the protocol no longer imports it.

Implementation note (B): the stream B worktree started at `58e46c6` without stream A's commit;
it was fast-forwarded to `76bf9c2` before any work.

Implementation note (B): per the stream B task, B updated `server/src/ToyArtEngine.Server/README.md`
(contract §16.1 lists it under E): public API, the `ToyArt:Realtime` table, the pipeline order,
`/ws` and `persistent` in the endpoint table, log categories, metrics and modules.

Implementation note (B): `ToyArtEngine.Server.csproj` now references `ToyArtEngine.Protocol`, so the
Server NuGet package depends on the Protocol package (same lockstep version).

Implementation note (B): new folders `Realtime/` (`RealtimeEndpoints`, `RealtimeOriginPolicy`,
`RealtimeConnection` + `.Send.cs`, `RealtimeHandshake`, `RealtimeHub`, `PlayerRegistry`,
`MessageRateLimiter`, `RealtimeCodec`, `RealtimeLog`, `RealtimeServices`) and `Rooms/`
(`RoomManager`, `Room` + `.OwnedUpdates.cs`, `RoomCommand`, `RoomMember`, `ServerEntity`,
`ComponentNameTable`, `SnapshotBuilder`, `SanityChecks`, `RoomSettings`, `RoomTickLoop` with
`TickSchedule`, `RoomIds`, `IRoomClient`, `Player`, `RoomsLog`). Only `RealtimeEndpoints`
(`Path`), `RealtimeOptions` and `RealtimeValidationOptions` are public.

Implementation note (B): `tools/server/realtime_smoke.ts` (+ `realtime_smoke_test.ts` with a fake
socket) holds the `/ws` step of `server:smoke`; `aot_smoke.ts` calls it after the guest sign-in. It
imports `packages/net/src/generated/protocol.g.ts` directly (not `mod.ts`) and quick joins
`level.smoke`. Verified locally against a running (non-AOT) DevHost over Deno's `WebSocket`.

Implementation note (C1): `packages/net/src/realtime/` is split by concept: `realtime_client.ts`
(the state machine), `realtime_client_support.ts` (defaults, close codes, default timers and
WebSocket factory, the WelcomeInfo shape), `transport.ts` (one socket: send queue, decode,
stats, delay lines), `heartbeat.ts`, `clock_sync.ts`, `net_stats.ts`, `network_simulation.ts`,
`realtime_rooms.ts` + `room_requests.ts`, `component_name_table.ts`, `realtime_url.ts`.
`realtime_client.ts` is one class of about 590 lines (the DEV-06 "one cohesive class"
exception); split the incoming-message handling into its own module before it grows.

Implementation note (C1): test helpers besides the two the contract names, all under the
`fake_realtime_*.ts` pattern: `fake_realtime_clock.ts` (fake `now`, `wallClock`, `timers`,
`await advance(ms)`), `fake_realtime_room.ts` (the fake server's Room, Entity store and
Snapshots), `fake_realtime_rig.ts` (`createFakeRealtimeRig()`: clock + server + client
factory; the easiest entry point for C2 and D tests). `fake_websocket.ts` delivers frames,
opens and closes through microtasks; `advance()` and `settle()` let them run.

Implementation note (C1): `mod.ts` additionally exports `REALTIME_PATH` (§7.2) and
`REALTIME_SUBPROTOCOLS` (`{ msgpack: "toyart-msgpack", json: "toyart-json" }`) and the
`GuestOptions` type; the tuned defaults (`DEFAULT_RECONNECT_DELAYS_MS`, `HANDSHAKE_TIMEOUT_MS`,
`CLIENT_CLOSE_CODES`, `BACKPRESSURE_BYTES`, …) stay module exports, not package exports.

Implementation note (C2): `@toyart/net` now imports `@toyart/world` (`spawnPrefab`, as §2 says).
Two files outside C2 must follow: `packages/engine/src/layering_test.ts` (stream D) must allow
`net: ["core", "world"]` in `ALLOWED_PACKAGE_IMPORTS` (it fails until then with "remote_copies.ts
-> world/mod.ts (net imports only core)"), and `netInfo.dependsOn` in `packages/net/mod.ts`
(stream C1) should list `"@toyart/world"`.

Implementation note (D): stream D's files besides the ones §2 names: in `packages/engine/src/net/`
`realtime_options.ts` (the `multiplayer` options, their resolution and the Level key),
`realtime_glue.ts` (client, replication Plugin, `game.room` and the URL fragment per Game),
`realtime_token.ts` (the Hello's Access Token, §11.3 note), `game_room.ts` (`GameRoom`, start-up,
auto-join, rejoin) and `connection_screens.ts`; `packages/engine/src/automation_room.ts`
(`__toyart.room`); `packages/engine/src/dev/panels/network_panel.tsx`;
`apps/sandbox/src/multiplayer.ts` (Plugin `sandboxMultiplayer` with `toyBadge`);
`apps/sandbox/e2e/rooms.e2e.ts` and `rooms_page.ts`.

Implementation note (D): two files outside stream D changed, because the M09 behaviour needs them
and their streams were finished: `packages/ui/src/screens/define_screen.ts` (`SCREEN_NAME` also
accepts `engine.<area>.<name>`, so the §11.4 names `engine.net.<kind>` pass the Screen Stack's
check; + a case in `screen_errors_test.ts`) and `packages/net/src/replication/snapshot_apply.ts`
(the §10.7 hold state only after a copy that stood still; + a case in `interpolation_test.ts`).
The ui `README.md` (stream E) should mention the `engine.` namespace rule.

---

## 3. Protocol DSL, codegen, versioning and fixtures (NET-02, NET-21, QA-06)

### 3.1 DSL (`protocol/dsl.ts`)

```ts
/** Scalar shorthands, accepted wherever a FieldType is (defaults of §3.1 limits apply). */
export type ScalarName =
  | "bool"
  | "int32"
  | "uint32"
  | "int64"
  | "float32"
  | "float64"
  | "string"
  | "bytes";

export type FieldType =
  | ScalarName
  | IntType
  | StringType
  | BytesType
  | ArrayType
  | OptionalType
  | EnumDef
  | StructDef;

export interface IntType {
  readonly kind: "int32" | "uint32" | "int64";
  readonly min?: number;
  readonly max?: number;
}
export interface StringType {
  readonly kind: "string";
  readonly maxLength: number;
}
export interface BytesType {
  readonly kind: "bytes";
  readonly maxBytes: number;
}
export interface ArrayType {
  readonly kind: "array";
  readonly item: FieldType;
  readonly maxItems: number;
}
export interface OptionalType {
  readonly kind: "optional";
  readonly value: FieldType;
}

/** Ordered map of camelCase field name to type. Order is the wire layout. */
export type FieldMap = Readonly<Record<string, FieldType>>;

export interface EnumDef {
  readonly kind: "enum";
  readonly name: string; // PascalCase
  readonly doc: string;
  /** camelCase member names; the wire value is the index. Append only. */
  readonly values: readonly string[];
}
export interface StructDef {
  readonly kind: "struct";
  readonly name: string;
  readonly doc: string;
  readonly fields: FieldMap;
}
export type Direction = "toServer" | "toClient";
export interface MessageDef {
  readonly id: number; // 1..9999 (engine range; Game protocols use 10000+ in NET-24)
  readonly name: string;
  readonly doc: string;
  readonly direction: Direction;
  readonly fields: FieldMap;
}

export const t: {
  int32(limits?: { min?: number; max?: number }): IntType;
  uint32(limits?: { min?: number; max?: number }): IntType;
  int64(limits?: { min?: number; max?: number }): IntType;
  string(maxLength: number): StringType;
  bytes(maxBytes: number): BytesType;
  array(item: FieldType, maxItems: number): ArrayType;
  optional(value: FieldType): OptionalType;
};
export function enumType(name: string, doc: string, values: readonly string[]): EnumDef;
export function struct(name: string, doc: string, fields: FieldMap): StructDef;
export function message(
  id: number,
  name: string,
  doc: string,
  direction: Direction,
  fields: FieldMap,
): MessageDef;
```

- Shorthand defaults: `"string"` = `t.string(256)`, `"bytes"` = `t.bytes(4096)`; integer
  shorthands have their type's full range (`int64`: the safe-integer range ±2^53−1).
- `optional` may not wrap `optional`; arrays of `optional` are refused. Structs may nest structs and
  arrays (depth is limited by §4.3, not by the DSL).
- Codegen validates: unique message ids and names, unique struct and enum names, PascalCase type
  names, camelCase fields and enum values, ids in 1..9999, positive limits, at least one enum
  value, every referenced struct/enum reachable from `schema.ts` exports.
- Wire mapping: messages and structs are MessagePack arrays in field order; enums are integers
  (index); `optional` absent is `nil`; `bool`, ints, floats, strings, bytes as their MessagePack
  types.
- TS mapping: `int32`/`uint32`/`int64`/floats → `number`; `string`; `bytes` → `Uint8Array`;
  `array` → `T[]`; `optional` → `T | null`; enums → string-literal unions of the member names;
  structs → interfaces. C# mapping: `int`, `uint`, `long`, `float`, `double`, `string`, `byte[]`,
  `T[]`, nullable (`T?` for value types and structs-as-classes), `enum <Name> : int` with PascalCase
  members, `[MessagePackObject] sealed partial class` for structs and messages.

### 3.2 Generated TS (`packages/net/src/generated/protocol.g.ts`)

```ts
export const PROTOCOL_VERSION: number;
/** First 16 hex chars of SHA-256 over the canonical schema description (diagnostics only). */
export const PROTOCOL_SCHEMA_HASH: string;
export const MessageId: { readonly Ping: 1; readonly Pong: 2; /* … every message */ };

// One interface per struct and message, one union per enum, e.g.:
export interface NetTransform { chunkX: number; chunkZ: number; x: number; y: number; z: number; rotation: number }
export type RefusalReason = "versionMismatch" | "unauthorized" | /* … */ "malformed";

export type ProtocolMessage = { type: "Ping"; data: Ping } | /* … every message */;
export type ToServerMessage = Extract<ProtocolMessage, { type: "Ping" | "Hello" | /* … */ }>;
export type ToClientMessage = Extract<ProtocolMessage, { type: "Pong" | "Welcome" | /* … */ }>;
export type ProtocolMessageType = ProtocolMessage["type"];

/** MessagePack `[id, [fields…]]`. Writes into `writer` when given (reused buffers). */
export function encodeMessage(message: ProtocolMessage, writer?: MessagePackWriter): Uint8Array;
/** Decodes and validates; throws ToyArtError TAE8107 with the field path on any problem. */
export function decodeMessage(bytes: Uint8Array, limits?: Partial<WireLimits>): ProtocolMessage;
/** JSON debug form: `{"type":"Snapshot","data":{…}}` (named fields, enum names, base64 bytes). */
export function encodeMessageJson(message: ProtocolMessage): string;
export function decodeMessageJson(text: string, limits?: Partial<WireLimits>): ProtocolMessage;
/** The message's direction from the schema. */
export function messageDirection(type: ProtocolMessageType): "toServer" | "toClient";
```

- The decoder accepts **fewer** fields than the schema (missing trailing fields get their default:
  `0`, `false`, `""`, empty bytes, `[]`, `null` for optional, the first enum member; a missing
  non-optional struct is a TAE8107) and **more** fields (ignored). The C# side behaves the same.
- `encodeMessage` with a supplied writer allocates only the returned subarray view; the replication
  send path reuses one writer (§10.5).

Implementation note (A): the generated protocol exports an interface `ComponentName` (the
struct of §5), and `@toyart/core` exports a type `ComponentName` (the Component type-map key).
`@toyart/engine` re-exports net names one by one, so nothing clashes today; stream D must not
re-export the struct under that name (alias it, e.g. `NetComponentName`, if it is needed).

### 3.3 Versioning (NET-21)

- `schema.ts` exports `protocolVersion = 1` (M09 is the first real version; M00's Ping/Pong had
  none).
- `deno task codegen` reads `protocol/protocol.lock.json` (`{ protocolVersion, schemaHash,
  messages, structs, enums }` with each field's name and canonical type). At the **same** version it
  fails with **TAE8201** (codegen prints the code, the changed item and "bump protocolVersion in
  protocol/schema.ts") when a message/struct field is removed, renamed, reordered or retyped (a limit
  change is not a type change), a message id changes, a message or struct is removed, or an enum
  value is removed or reordered. Appending fields, messages, structs and enum values is allowed and
  updates the lock. A **higher** version rewrites the lock; a lower one fails (TAE8201).
- `codegen:check` fails when the lock, either generated file or the fixtures are stale.
- The handshake compares `protocolVersion` only (§7.3). `PROTOCOL_SCHEMA_HASH` is sent and logged
  for diagnostics; a hash difference at the same version is normal (additive change).

Implementation note (A): the lock records each message's `direction` too; changing it at the
same version is a breaking change (TAE8201). Struct and enum names are compared by name, so a
rename reads as "removed or renamed".

Implementation note (A): `PROTOCOL_SCHEMA_HASH` covers the version, enums, structs and messages
with their limits (not the doc strings).

### 3.4 Fixtures (QA-06)

Codegen writes `schemas/fixtures/protocol/messages.json`:

```jsonc
{
  "protocolVersion": 1,
  "cases": [
    {
      "name": "Snapshot", // "<Message>" or "<Message>.<variant>"
      "id": 15,
      "json": { "type": "Snapshot", "data": {/* … */} }, // the JSON debug form
      "msgpack": "92 0f 98 …" // lowercase hex, single spaces
    }
  ]
}
```

- One case per message with every optional present and every array of two items; plus one
  `<Message>.empty` case per message with optionals absent and arrays empty. Sample values are
  deterministic (codegen's own counter), cover every integer width the field's limits allow
  (fixint, uint8/16/32, negative fixint, int8/16/32, and an int64 above 2^32 where allowed), floats
  that are exact in their width (`0.5`, `-2.25`, `1024.125`), ASCII and non-ASCII strings
  (`"toy-ä✓"`), and bytes of 0, 1 and 300 bytes across the file.
- TS test (`packages/net/src/generated/protocol_fixtures_test.ts`): for every case,
  `encodeMessage(decodeMessageJson(json))` equals the hex, `decodeMessage(hex)` deep-equals the JSON
  form, `encodeMessageJson` round-trips.
- C# test (`server/tests/…/Protocol/ProtocolFixtureTests.cs`): for every case, the generated
  `ProtocolCodec.Decode(hex)` succeeds, `ProtocolCodec.Encode` gives the same bytes, and
  `ProtocolJson.Write` parses to a JSON tree equal to `json` (`JsonNode.DeepEquals`); then
  `ProtocolJson.Read(json)` encodes to the same bytes. A further test decodes a case with two extra
  trailing elements and one with the last field missing.
- `ProtocolRoundTripTests` (Ping bytes) stays as it is.

Implementation note (A): the fixture sample values rotate through 5, 200, 40 000, 3·10^9, 5·10^9,
−7, −100, −30 000, −2·10^9, −5·10^9 (skipping those outside a field's limits), strings `"toy"`,
`"toy-ä✓"`, `"level.tabletop"` (cut to the field's limit) and bytes of 1, 300 and 0 bytes. The
schema has no float field; codegen's float samples (0.5, −2.25, 1024.125) are covered by a
codegen test with a test schema.

Implementation note (review): the string samples also include `"toy-ä✓-"` repeated 4 times (40
UTF-8 bytes, str8 where a field allows 28 code units), and every field that allows 210 code units
(the Hello `accessToken`, the `message` strings) gets `"toy-ä✓-"` repeated 30 times (300 UTF-8
bytes, str16), so the C# fixture test cross-checks the str8 and str16 headers. Samples are cut to
the field's limit without splitting a surrogate pair (`cutString`). The codegen test walks the
fixture MessagePack structurally and requires value type codes `cc`–`cf`, `d0`–`d3`, `c4`, `c5`,
`d9` and `da` (a raw byte search also matched blob payload bytes).

---

## 4. Wire codec, JSON debug mode and limits (NET-03, NET-04, SEC-03)

### 4.1 TS writer and reader (`packages/net/src/wire/`)

```ts
export class MessagePackWriter {
  constructor(initialCapacity?: number); // default 1024; grows by doubling
  reset(): void;
  writeNil(): void;
  writeBool(value: boolean): void;
  /** Smallest form by value, MessagePack-CSharp rules; throws for non-integers and |v| > 2^53−1. */
  writeInt(value: number): void;
  writeFloat32(value: number): void;
  writeFloat64(value: number): void;
  writeString(value: string): void;
  writeBytes(value: Uint8Array): void;
  writeArrayHeader(length: number): void;
  writeMapHeader(length: number): void;
  /** View of the bytes written since reset (valid until the next write or reset). */
  view(): Uint8Array;
  /** Copy of the bytes written since reset. */
  toBytes(): Uint8Array;
}

export interface WireLimits {
  readonly maxBytes: number; // whole message
  readonly maxDepth: number; // nested arrays/maps, envelope included
}
export const CLIENT_DECODE_LIMITS: WireLimits; // { maxBytes: 4 * 1024 * 1024, maxDepth: 16 } TUNED

export class MessagePackReader {
  constructor(bytes: Uint8Array, limits: WireLimits);
  readonly offset: number;
  peekType(): "nil" | "bool" | "int" | "float" | "string" | "bytes" | "array" | "map";
  readNil(): void;
  readBool(): boolean;
  readInt(): number; // any integer form; throws beyond ±2^53−1
  readNumber(): number; // integer or float form
  readString(): string;
  readBytes(): Uint8Array; // copy
  readArrayHeader(): number; // counts depth
  readMapHeader(): number;
  endContainer(): void; // pops depth
  skip(): void; // skips one value (extra trailing fields)
  isAtEnd(): boolean;
}

/** Generic value codec for opaque Component blobs (§10.4): plain JSON-like data only. */
export function encodeValue(value: unknown, writer: MessagePackWriter): void;
export function decodeValue(bytes: Uint8Array, limits: WireLimits): unknown;
```

- Integer encoding rule (both sides): `v ≥ 0`: positive fixint (≤ 127), uint8, uint16, uint32,
  uint64; `v < 0`: negative fixint (≥ −32), int8, int16, int32, int64. Floats by declared width.
  Strings by UTF-8 byte length: fixstr (≤ 31), str8, str16, str32. Bytes: bin8, bin16, bin32.
- `encodeValue` writes objects as maps with keys in insertion order, integers by the rule above,
  non-integers as float64, `undefined` is refused (TAE8109 at the replication layer).
- Reader errors are `ToyArtError` TAE8107 with the byte offset and the message/field path the
  generated decoder adds.

Implementation note (A): `encodeMessage` and `encodeMessageJson` validate the message first and
throw TAE8107 with the path (`OwnedUpdate.entities[0].components[0].componentId`). Field paths
start with the message name; array items are `[i]`.

Implementation note (A): `encodeMessage(message, writer)` resets the supplied writer; with or
without one it returns `writer.view()` (no copy), valid until the writer's next use.

Implementation note (A): the envelope must be exactly `[id, fields]`; trailing bytes after it,
an unknown id or a non-array field list are TAE8107 (C#: `ProtocolMessageException`).

Implementation note (A): decoders check an array's item count against `maxItems` before reading
any item, and every container's count against the remaining bytes.

Implementation note (review): the `maxItems`-before-items guarantee holds for the TypeScript
decoder only. `ProtocolCodec.Decode` in C# deserializes with MessagePack-CSharp's array formatters
and checks `maxItems` in `ProtocolValidation` afterwards; there `MaxMessageBytes` bounds every
array count (at most one item per remaining byte), so a message before `Hello` can make the server
build at most about 65 000 empty items before it is refused with TAE8905.

Implementation note (A): string limits count UTF-16 code units on both sides (`string.length`,
C# `string.Length`).

Implementation note (A): the TAE8107 parameters are `{ path, offset, reason }` (`offset` null for
JSON); the other TAE81xx parameter shapes are in `realtime_errors.ts` (C1 may extend them).

Implementation note (A): `encodeValue` refuses `undefined`, functions, symbols, bigints, class
instances (anything but plain objects, arrays and `Uint8Array`) and nesting deeper than 64 (a
cycle) with TAE8107 and the path in `details.path`; the replication layer reports TAE8109.
`decodeValue` keeps a `__proto__` key as an own data property.

Implementation note (A): the JSON debug form writes an absent optional as `null`; on read a
missing field gets its default, `null` for a non-optional field is TAE8107, a missing `data` is
`{}`, unknown fields are ignored. Bytes are standard base64 with padding. JSON depth counts the
root object as 1, like the MessagePack envelope.

Implementation note (A): enum value lists and name→index tables in the generated TS are module
private; only the §3.2 names are exported.

### 4.2 JSON debug mode (NET-04)

- Subprotocols: `toyart-msgpack` (binary frames, default) and `toyart-json` (text frames). The
  client always offers exactly one. A server with JSON disabled closes a `toyart-json` connection
  after sending `Refused{ reason: "jsonDebugDisabled", code: "TAE8915" }` as JSON.
- `ToyArt:Realtime:AllowJsonDebug`: `null` (default) = allowed in Development only; `true`/`false`
  force it.
- The JSON form is the fixture's `json` form. Integers are JSON numbers (int64 within ±2^53−1).
- The client's encoding is switched live by reconnecting with the other subprotocol and resuming
  (`RealtimeClient.setEncoding`, §7.1).

### 4.3 Server decode limits (SEC-03)

- A text or binary message larger than `Realtime:MaxMessageBytes` (default 65 536) is refused
  while it is being received (frames are accumulated with the cap): the server logs TAE8904 and
  closes with WebSocket status 1009. Nothing is decoded.
- Decoding uses `MessagePackSecurity.UntrustedData.WithMaximumObjectGraphDepth(MaxMessageDepth)`
  (default 12; JSON: the same depth via `JsonReaderOptions.MaxDepth`). A too-deep, malformed or
  invalid message (unknown id, wrong envelope, a `toClient` message, unknown enum value, an integer
  outside its limits, a string, bytes or array over its limit) is refused: log TAE8905 with the
  path, send `Disconnect{ reason: "malformedMessage", code: "TAE8905" }`, close with 1008. No Room
  command is posted.
- Generated C#: `ProtocolCodec.Decode(ReadOnlyMemory<byte>, ProtocolLimits) → IProtocolMessage`,
  `ProtocolCodec.Encode(IProtocolMessage, IBufferWriter<byte>)`, `ProtocolJson.Read(string,
  ProtocolLimits)`, `ProtocolJson.Write(Utf8JsonWriter, IProtocolMessage)`,
  `ProtocolValidation.Validate(IProtocolMessage) → string?` (null when valid, else `<path>: <rule>`),
  `ProtocolInfo.Version`, `ProtocolInfo.SchemaHash`, `ProtocolInfo.DirectionOf(int id)`. Every
  message class implements `IProtocolMessage { int MessageId { get; } }`. The resolver used is the
  source-generated one (no `DynamicObjectResolver`); `server:smoke` proves it under Native AOT.

Implementation note (A): additions to the §4.3 C# surface: `ProtocolDirection` (the return type
of `ProtocolInfo.DirectionOf`, which throws `ArgumentOutOfRangeException` for an unknown id),
`ProtocolInfo.NameOf(id)` (null when unknown), `ProtocolMessageException` (`Path`, `Rule`; thrown
by `Decode`, `Read` and by `Encode`/`Write` on an invalid message), `ProtocolLimits` as a class
`(maxBytes, maxDepth)` with `ProtocolLimits.ServerDefault` (65 536, 12), `ProtocolCodec.Options`,
`ProtocolCodec.Encode(message) → byte[]`, `ProtocolJson.Write(message) → string`,
`ProtocolValidation.ThrowIfInvalid`, and the internal source-generated `ProtocolResolver`
(`CompositeResolver(ProtocolResolver, BuiltinResolver)`, no dynamic resolver).

Implementation note (CI): the first Native AOT publish of the DevHost failed: MessagePack reported
AOT and trim warnings (IL3053, IL2104) because `MessagePackSerializerOptions.Standard` and
`MessagePackSerializer` reach the standard resolver and with it the reflection-based resolvers.
`ProtocolCodec` now builds its options with `new MessagePackSerializerOptions(resolver)` and calls
`Resolver.GetFormatterWithVerify<T>()` directly. Two warnings stay inside MessagePack
(`MessagePackSerializerOptions.LoadType`, `ObjectFallbackEqualityComparer`); the protocol reaches
neither (no typeless data, no maps), so the DevHost suppresses MessagePack's summary warnings
(`NoWarn` IL2104 and IL3053, with the reason in `ToyArtEngine.DevHost.csproj`).

Implementation note (A): `ProtocolCodec.Decode` first walks the whole message once with a
MessagePack reader and an explicit depth stack, so the depth limit also covers skipped extra
fields (MessagePack-CSharp's own depth check only sees what its formatters read); then it
deserializes with `UntrustedData.WithMaximumObjectGraphDepth(MaxDepth)` and the reader depth
starting at 1 for the envelope; then validates. Extension types are refused.

Implementation note (A): non-optional struct properties are initialized `= null!`, so a missing
struct is rejected by validation like in TS (`Correction.transform`); server code must set every
struct field when it builds a message. Strings, bytes and arrays default to empty, so a missing
trailing field of those types decodes like TS. Verified: MessagePack-CSharp v3's generated
formatters keep these initializers for missing trailing fields.

Implementation note (A): `ProtocolValidation` also checks `int64` fields against ±2^53−1 (TS
cannot represent more), and null strings, bytes and arrays (`"required"`).

---

## 5. Messages (`protocol/schema.ts`)

This is the binding message list. Field order is the wire order. Limits not shown use the §3.1
defaults.

```ts
export const protocolVersion = 1;

// ---- Enums ---------------------------------------------------------------
export const ServerMode = enumType("ServerMode", "How the server hosts Rooms.", ["rooms", "singlePlayer"]);
export const RefusalReason = enumType("RefusalReason", "Why the server refused a Hello.", [
  "versionMismatch", "unauthorized", "jsonDebugDisabled", "helloTimeout", "serverFull", "malformed",
]);
export const RoomRefusalReason = enumType("RoomRefusalReason", "Why a create or join failed.", [
  "notFound", "full", "roomLimit", "singlePlayer", "invalidLevel", "busy",
]);
export const LeaveReason = enumType("LeaveReason", "Why a Player left a Room.", [
  "left", "kicked", "replaced", "roomClosed", "graceExpired",
]);
export const DisconnectReason = enumType("DisconnectReason", "Why the server is closing the connection.", [
  "kicked", "replaced", "rateLimited", "slowConsumer", "malformedMessage", "timeout", "serverShutdown",
]);
export const CorrectionReason = enumType("CorrectionReason", "Which sanity check corrected an owned update.", [
  "speed", "teleport", "outOfBounds",
]);

// ---- Structs -------------------------------------------------------------
export const NetTransform = struct("NetTransform", "Quantized transform (§6).", {
  chunkX: "int32", chunkZ: "int32",
  x: "int32", y: "int32", z: "int32",   // mm: x, z Chunk-local; y absolute
  rotation: "uint32",                    // smallest-three
});
export const NetVector = struct("NetVector", "Velocity in mm/s.", { x: "int32", y: "int32", z: "int32" });
export const ComponentBlob = struct("ComponentBlob", "One opaque replicated Component.", {
  componentId: t.int32({ min: 1, max: 4096 }),
  data: t.bytes(4096),
});
export const ComponentName = struct("ComponentName", "One entry of a Room's Component name table.", {
  componentId: t.int32({ min: 1, max: 4096 }),
  name: t.string(64),
});
export const RoomInfo = struct("RoomInfo", "A Room as clients see it.", {
  roomId: t.string(32), joinCode: t.string(8), level: t.string(128),
  players: t.int32({ min: 0 }), maxPlayers: t.int32({ min: 1 }), isPrivate: "bool",
});
export const EntitySpawn = struct("EntitySpawn", "A replicated Entity new to this connection.", {
  netId: t.uint32({ min: 1 }), ownerPlayerId: t.int32({ min: 0 }),
  prefab: t.string(128), level: t.string(128),
  transform: NetTransform, velocity: NetVector,
  components: t.array(ComponentBlob, 64),
});
export const EntityUpdate = struct("EntityUpdate", "Changes of a known replicated Entity.", {
  netId: t.uint32({ min: 1 }),
  transform: t.optional(NetTransform), velocity: t.optional(NetVector),
  level: t.optional(t.string(128)),
  components: t.array(ComponentBlob, 64),
  removedComponents: t.array(t.int32({ min: 1, max: 4096 }), 64),
});
export const OwnedEntityState = struct("OwnedEntityState", "An Owner's state of one owned Entity.", {
  netId: t.uint32({ min: 1 }),
  transform: NetTransform, velocity: NetVector,
  teleport: "bool",                                   // moved by a teleport since the last update
  level: t.optional(t.string(128)),                   // sent on the first update and on change
  prefab: t.optional(t.string(128)),                  // sent on the first update
  components: t.array(ComponentBlob, 64),             // changed blobs only
  removedComponents: t.array(t.int32({ min: 1, max: 4096 }), 64),
});

// ---- Messages ------------------------------------------------------------
message(1, "Ping", "Latency probe and heartbeat.", "toServer", { clientTimeMs: "int64" }),
message(2, "Pong", "Reply to a Ping.", "toClient", { clientTimeMs: "int64", serverTimeMs: "int64" }),
message(3, "Hello", "First message of a connection.", "toServer", {
  protocolVersion: "int32", schemaHash: t.string(32), engineVersion: t.string(64),
  accessToken: t.string(2048), resumeToken: t.string(128), clientTimeMs: "int64",
}),
message(4, "Welcome", "The server accepted the Hello.", "toClient", {
  connectionId: t.string(64), playerId: t.int32({ min: 1 }), accountId: t.string(64),
  displayName: t.string(64), mode: ServerMode, protocolVersion: "int32", engineVersion: t.string(64),
  serverTimeMs: "int64", tickRateHz: t.int32({ min: 1, max: 240 }), chunkSizeMeters: t.int32({ min: 1 }),
  heartbeatMs: t.int32({ min: 100 }), timeoutMs: t.int32({ min: 1000 }),
  resumeToken: t.string(128), resumeGraceMs: t.int32({ min: 0 }), resumed: "bool",
  room: t.optional(RoomInfo), playerNetId: t.uint32(),          // 0 when not in a Room
  maxMessageBytes: t.int32({ min: 1024 }), maxComponentBytes: t.int32({ min: 1 }),
}),
message(5, "Refused", "The server refused the Hello and closes.", "toClient", {
  reason: RefusalReason, code: t.string(16), serverProtocolVersion: "int32", message: t.string(512),
}),
message(6, "ListRooms", "List open public Rooms.", "toServer", { requestId: "uint32", level: t.string(128) }),
message(7, "RoomList", "Answer to ListRooms.", "toClient", { requestId: "uint32", rooms: t.array(RoomInfo, 256) }),
message(8, "CreateRoom", "Create a Room and join it.", "toServer", {
  requestId: "uint32", level: t.string(128), isPrivate: "bool", components: t.array(t.string(64), 64),
}),
message(9, "JoinRoom", "Join a Room by id or Join Code.", "toServer", {
  requestId: "uint32", roomId: t.string(32), joinCode: t.string(8), components: t.array(t.string(64), 64),
}),
message(10, "QuickJoin", "Join the fullest open public Room of a Level, or create one.", "toServer", {
  requestId: "uint32", level: t.string(128), components: t.array(t.string(64), 64),
}),
message(11, "RoomJoined", "The Player is in the Room.", "toClient", {
  requestId: "uint32", room: RoomInfo, playerId: t.int32({ min: 1 }), playerNetId: t.uint32({ min: 1 }),
  serverTick: "uint32", componentNames: t.array(ComponentName, 4096),
}),
message(12, "RoomRefused", "A create, join or quick join failed.", "toClient", {
  requestId: "uint32", reason: RoomRefusalReason, code: t.string(16),
}),
message(13, "LeaveRoom", "Leave the current Room.", "toServer", { requestId: "uint32" }),
message(14, "RoomLeft", "The Player is no longer in the Room.", "toClient", {
  requestId: "uint32", reason: LeaveReason, code: t.string(16),       // requestId 0: server-initiated
}),
message(15, "Snapshot", "Replicated state at one server Tick (delta unless full).", "toClient", {
  serverTick: "uint32", serverTimeMs: "int64", full: "bool", players: t.int32({ min: 0 }),
  componentNames: t.array(ComponentName, 4096),       // table entries new to this connection
  spawns: t.array(EntitySpawn, 4096), updates: t.array(EntityUpdate, 4096),
  despawns: t.array(t.uint32({ min: 1 }), 4096),
}),
message(16, "OwnedUpdate", "The Owner's state of its Entities.", "toServer", {
  clientSeq: "uint32", playerId: t.int32({ min: 1 }), entities: t.array(OwnedEntityState, 32),
}),
message(17, "Correction", "The server rejected an owned update; here is the accepted state.", "toClient", {
  netId: t.uint32({ min: 1 }), clientSeq: "uint32", reason: CorrectionReason,
  transform: NetTransform, velocity: NetVector,
}),
message(18, "Disconnect", "The server closes the connection after this message.", "toClient", {
  reason: DisconnectReason, code: t.string(16), message: t.string(512),
}),
```

Notes:

- `requestId` correlates a request with its answer; the client numbers from 1. Server-initiated
  answers use 0.
- `players` counts the Room's Players including those in the grace window.
- Join Codes are 4 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (TUNED: 32^4 ≈ 1 M codes),
  unique among open Rooms, case-insensitive on input.
- Level strings are the client's Level key: `world.resource("level").current` (an Asset ID such as
  `level.tabletop`, or a code Level name). The server checks only the pattern
  `^[a-z0-9][a-z0-9._/-]{0,127}$` (TAE8909 `invalidLevel` otherwise); it does not read Levels in
  M09.

---

## 6. Quantization (NET-10)

TS in `packages/net/src/replication/quantize.ts`, C# in
`server/src/ToyArtEngine.Protocol/Quantization.cs` (the server validates in metres and builds
Corrections), sharing `schemas/fixtures/net-quantization.json` (positions near 0, negative, at
Chunk borders, ±20,000 km; rotations including the four largest-component cases, sign flips and
near-identity; velocities and clamping).

```ts
export const POSITION_UNIT_M = 0.001;
export const ROTATION_BITS = 10;
/** World Position (m) → NetTransform position fields; chunkSize from Welcome.chunkSizeMeters. */
export function quantizePosition(
  position: Readonly<Vec3>,
  chunkSizeMeters: number,
  out: NetTransform,
): NetTransform;
export function dequantizePosition(
  transform: Readonly<NetTransform>,
  chunkSizeMeters: number,
  out: Vec3,
): Vec3;
export function quantizeRotation(rotation: Readonly<Quat>): number; // uint32
export function dequantizeRotation(packed: number, out: Quat): Quat;
export function quantizeVelocity(velocity: Readonly<Vec3>, out: NetVector): NetVector;
export function dequantizeVelocity(velocity: Readonly<NetVector>, out: Vec3): Vec3;
```

- Position: `chunkX = floor(x / size)`, `chunkZ = floor(z / size)`, local `x = round((x −
  chunkX·size)·1000)` (0 ≤ local ≤ size·1000), same for z; `y = round(y·1000)`. Values outside int32
  (|y| > 2,147 km) clamp and are refused by the server as `outOfBounds`. `round` is
  round-half-away-from-zero on both sides (`Math.round` is not: TS uses `Math.sign(v)·Math.round(|v|)`;
  C# `Math.Round(v, MidpointRounding.AwayFromZero)`).
- Rotation: normalize; find the largest |component| (ties: lowest index of x, y, z, w); negate all
  if it is negative; map the other three (in x, y, z, w order without the largest) from
  [−1/√2, 1/√2] to 0..1023 by `round((v·√2 + 1)/2 · 1023)`, clamped; pack `index << 30 | a << 20 | b
  << 10 | c` as an unsigned 32-bit value. Decoding reconstructs the largest as `√(1 − a² − b² − c²)`.
- Velocity: `round(v·1000)` per axis, clamped to int32.

Implementation note (A): the C# quantization API uses doubles and tuples:
`QuantizePosition(x, y, z, chunkSizeMeters) → NetTransform` (rotation 0),
`DequantizePosition(transform, size) → (X, Y, Z)`, `QuantizeRotation(x, y, z, w) → uint`,
`DequantizeRotation(packed) → (X, Y, Z, W)`, `QuantizeVelocity(x, y, z) → NetVector`,
`DequantizeVelocity(velocity) → (X, Y, Z)`; constants `PositionUnitMeters`, `RotationBits`.
`quantizePosition` (TS) leaves `out.rotation` untouched.

Implementation note (A): a zero or non-finite quaternion quantizes as identity. Chunk coordinates
are clamped to int32 like the other position fields.

Implementation note (A): the inputs of `schemas/fixtures/net-quantization.json` are hand-chosen;
the expected quantized integers were computed once with the TS implementation and spot-checked by
hand (identity packs to 3 758 621 184); dequantized values compare within 1e-9 on both sides.

---

## 7. Realtime client (NET-01, NET-05, NET-14, NET-15, NET-20 simulation, NET-30)

### 7.1 API (`packages/net/src/realtime/`)

```ts
export type RealtimeStatus = "idle" | "connecting" | "connected" | "reconnecting" | "closed";
export type RealtimeEncoding = "msgpack" | "json";

/** The minimal WebSocket the client needs (browser and Deno globals satisfy it). */
export interface WebSocketLike {
  binaryType: "arraybuffer" | "blob";
  readonly readyState: number;
  readonly protocol: string;
  readonly bufferedAmount: number;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number; reason: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  send(data: string | Uint8Array): void;
  close(code?: number, reason?: string): void;
}
export type WebSocketFactory = (url: string, protocols: string) => WebSocketLike;

export interface RealtimeTimers {
  setTimeout(callback: () => void, ms: number): number;
  clearTimeout(handle: number): void;
}

export interface RealtimeClientOptions {
  /** Game server origin (http/https) or the ws/wss URL of `/ws`. Default: the page origin. TAE8006 if invalid. */
  readonly serverUrl?: string;
  /** Current Access Token or null. Called before every connect; null still allows a resume. */
  readonly accessToken: () => string | null | Promise<string | null>;
  readonly encoding?: RealtimeEncoding; // default "msgpack"
  readonly webSocket?: WebSocketFactory; // default globalThis.WebSocket
  readonly now?: () => number; // monotonic ms; default performance.now
  readonly wallClock?: () => number; // Unix ms for clientTimeMs; default Date.now
  readonly timers?: RealtimeTimers; // default globalThis timers
  readonly engineVersion?: string; // sent in Hello, logged by the server
  readonly reconnectDelaysMs?: readonly number[]; // default [1000, 2000, 4000, 8000, 16000]
  readonly maxReconnectDelayMs?: number; // default 30000 (used after the list)
  readonly requestTimeoutMs?: number; // default 10000 (room requests)
  readonly simulation?: Partial<NetworkSimulationSettings>;
}

export interface WelcomeInfo {
  readonly connectionId: string;
  readonly playerId: number;
  readonly accountId: string;
  readonly displayName: string;
  readonly mode: ServerMode;
  readonly serverEngineVersion: string;
  readonly tickRateHz: number;
  readonly chunkSizeMeters: number;
  readonly heartbeatMs: number;
  readonly timeoutMs: number;
  readonly resumeGraceMs: number;
  readonly resumed: boolean;
  readonly maxMessageBytes: number;
  readonly maxComponentBytes: number;
}

export interface JoinedRoom {
  readonly info: RoomInfo;
  readonly playerId: number;
  readonly playerNetId: number;
  readonly joinedServerTick: number;
}

export interface ClockSync {
  /** Smoothed round-trip time (EWMA α = 1/8 over samples), ms; NaN before the first Pong. */
  readonly rttMs: number;
  /** Smoothed |rtt − srtt| (EWMA α = 1/4), ms. */
  readonly jitterMs: number;
  /** serverTime − localTime estimate, ms (median of the 3 lowest-RTT of the last 8 samples). */
  readonly offsetMs: number;
  readonly samples: number;
  /** Estimated server Unix ms now. */
  serverNow(): number;
}

export interface NetTypeStats {
  readonly type: ProtocolMessageType;
  readonly direction: "in" | "out";
  readonly messagesPerSecond: number;
  readonly bytesPerSecond: number;
  readonly totalBytes: number;
}
export interface NetStats {
  readonly inBytesPerSecond: number; // over the last 2 s window, TUNED
  readonly outBytesPerSecond: number;
  /** Percentage of messages the simulator marked lost over the last 10 s (0 without simulation). */
  readonly lossPercent: number;
  readonly snapshotsPerSecond: number;
  byType(): readonly NetTypeStats[];
}

export interface NetworkSimulationSettings {
  readonly latencyMs: number; // added one way, each direction (RTT + 2×latency)
  readonly jitterMs: number; // uniform 0..jitter extra, order kept
  readonly lossPercent: number; // 0..100: share of messages delayed by LOSS_RETRANSMIT_MS
}
export interface NetworkSimulation {
  readonly settings: NetworkSimulationSettings;
  readonly enabled: boolean; // any setting non-zero
  set(settings: Partial<NetworkSimulationSettings>): void;
  reset(): void;
}
export const LOSS_RETRANSMIT_MS = 200;

export interface RealtimeClient {
  readonly status: RealtimeStatus;
  readonly encoding: RealtimeEncoding;
  readonly welcome: WelcomeInfo | null;
  readonly room: JoinedRoom | null;
  readonly clock: ClockSync;
  readonly stats: NetStats;
  readonly simulation: NetworkSimulation;
  /** The Room's Component name table (id ↔ name), from RoomJoined and Snapshots. */
  readonly components: ComponentNameTable;
  /** Last error that changed the status (refusal, kick, failed resume), else null. */
  readonly lastError: ToyArtError | null;
  /** Seconds until the next reconnect attempt while "reconnecting", else null. */
  readonly nextAttemptInMs: number | null;
  readonly attempt: number;

  /** Opens the socket and completes the handshake. Rejects with TAE8101/8102/8103. */
  connect(): Promise<WelcomeInfo>;
  /** Closes for good (status "closed"); no reconnect. */
  close(): void;
  /** Reconnects with the other subprotocol and resumes. */
  setEncoding(encoding: RealtimeEncoding): Promise<void>;
  /** Development/tests: closes the socket abruptly (code 4000) so the reconnect path runs. */
  dropConnection(): void;
  /** Names sent with create/join/quick join (the replicated Components this client knows). */
  setDeclaredComponents(names: readonly string[]): void;

  listRooms(level?: string): Promise<readonly RoomInfo[]>;
  createRoom(
    options: { readonly level: string; readonly isPrivate?: boolean },
  ): Promise<JoinedRoom>;
  joinRoom(
    target: { readonly joinCode: string } | { readonly roomId: string },
  ): Promise<JoinedRoom>;
  quickJoin(level: string): Promise<JoinedRoom>;
  leaveRoom(): Promise<void>;

  /** Queues a toServer message (TAE8111 when not connected; refuses toClient types). */
  send(message: ToServerMessage): void;
  on<T extends ProtocolMessageType>(
    type: T,
    handler: (data: Extract<ProtocolMessage, { type: T }>["data"]) => void,
  ): () => void;
  onStatus(listener: (client: RealtimeClient) => void): () => void;
}

export interface ComponentNameTable {
  idOf(name: string): number | undefined;
  nameOf(id: number): string | undefined;
  readonly size: number;
}

export function createRealtimeClient(options: RealtimeClientOptions): RealtimeClient;
```

Room request rejections: `RoomRefused` → `ToyArtError` TAE8104 with `details.reason`; a timeout →
TAE8104 with `reason: "timeout"`; a request while not connected → TAE8111.

### 7.2 Transport (NET-01)

- URL: `serverUrl` http(s) origin → `ws(s)://host/ws` (`REALTIME_PATH = "/ws"`).
- One message per frame. Binary frames for msgpack (`binaryType = "arraybuffer"`), text for JSON.
- **Send queue:** `send` queues; the queue is flushed at once unless the simulator delays it.
  When `bufferedAmount` exceeds 1 MB (TUNED), queued `OwnedUpdate` messages are coalesced (only the
  newest is kept); other messages keep their order.
- Incoming messages are decoded with `CLIENT_DECODE_LIMITS`; a decode failure logs TAE8107 and
  closes the socket (code 4002), which runs the reconnect path.
- Bytes are counted per message type in both directions (`stats`), before the simulator.

Implementation note (C1): while the socket holds more than `BACKPRESSURE_BYTES` (1 MB) unsent,
the send queue holds every message and re-checks every `BACKPRESSURE_POLL_MS` (50 ms, TUNED);
queuing an `OwnedUpdate` in that state removes the queued older ones. Queues are per socket and
dropped with it.

Implementation note (review): "only the newest is kept" would lose deltas, since every
`OwnedUpdate` is a delta (§10.5: Level and Prefab on change, blobs on change, removals and the
teleport hint once) and nothing is acknowledged (ADR 0070). Coalescing therefore merges the
removed updates into the kept one (`mergeOwnedUpdates`, `realtime/owned_update_merge.ts`), per
Net Id: the newest transform and velocity; `teleport` if any had it; the newest non-null Level and
Prefab; the union of blobs, the newest per Component id winning and an older blob dropped when a
newer update removes that Component; the older removals not sent again later plus the newest
removals; entities only in older updates are carried over. One `OwnedUpdate` stays queued, with
the newest `clientSeq`; the traffic counters record the merged bytes. A merge of several partial
updates may exceed the byte budget `net.send` keeps per update; under 1 MB of backpressure that
is accepted. A smaller alternative was considered: report each coalesce to replication, which
would then resend Level, Prefab and every blob (`resetOwnedBaseline`) and force the teleport hint
on its next update.

### 7.3 Handshake (NET-05)

1. Open the socket with the subprotocol. 2. Send `Hello{ protocolVersion: PROTOCOL_VERSION,
schemaHash, engineVersion, accessToken: await accessToken() ?? "", resumeToken, clientTimeMs }`.
2. Wait for `Welcome` (timeout 10 s → TAE8101 and reconnect path) or `Refused`:

| `Refused.reason`    | Client                                                                               |
| ------------------- | ------------------------------------------------------------------------------------ |
| `versionMismatch`   | status `closed`, `lastError` TAE8102 (`details.serverProtocolVersion`); no reconnect |
| `unauthorized`      | when a resume token was sent: drop it and retry once without; else `closed`, TAE8103 |
| `jsonDebugDisabled` | switch to msgpack and reconnect at once                                              |
| others              | reconnect path                                                                       |

`Welcome.resumed` true: the client keeps its Room (`Welcome.room`, `playerNetId`) and expects a
full Snapshot. A Welcome with `resumed: false` while the client was in a Room means the grace window
was missed: `room` becomes null, `lastError` TAE8105, and the engine rejoins (§11.3).

Implementation note (C1): close codes the client uses: 1000 for `close()`, encoding switches
and after a `Refused`; 4000 `dropConnection()`; 4001 for both the handshake timeout and the
heartbeat timeout; 4002 for an undecodable message. The client does not wait for the socket's
close event after it closes a socket itself: it detaches the handlers and continues at once.

Implementation note (C1): the handshake timeout (10 s, `HANDSHAKE_TIMEOUT_MS`) runs from the
socket's creation, so a socket that never opens fails the attempt too.

### 7.4 Heartbeat and clock (NET-14)

- `Ping` five times at connect 200 ms apart (TUNED), then every `Welcome.heartbeatMs` (default
  5000). Every Pong is a clock sample: `rtt = now − sentAt`, `offset = serverTimeMs − (wallAtSend
  - rtt / 2)`.
- No message for `Welcome.timeoutMs` (default 15 000) → the client closes (4001) and reconnects.
- `serverNow()` = `wallClock() + offsetMs`, monotonic: it never decreases between calls (a negative
  offset change is applied as a slew of at most 10 % of elapsed time, TUNED).

Implementation note (C1): the first of the five startup Pings is sent with the Welcome, then
four more 200 ms apart, then one every `heartbeatMs` after the fifth. `clientTimeMs` is the
rounded wall clock; Pongs are matched by `clientTimeMs` (oldest first; at most 16 Pings wait).

Implementation note (C1): the Welcome's `serverTimeMs` against the Hello's send time seeds
`offsetMs` before the first Pong; it is not a sample (`samples` stays 0, `rttMs` NaN).

Implementation note (C1): the first sample sets `rttMs` to its RTT and `jitterMs` to 0; later
samples update the jitter against the previous smoothed RTT, then the RTT. With fewer than three
samples the offset is the median of those there are (the mean of two).

Implementation note (C1): `serverNow()` also holds its last value when the wall clock steps
back; the slew is measured on the monotonic clock (`now`).

Implementation note (review): the slew applies only after `serverNow()` has returned a value. Its
first call takes the current offset at once, also a negative one (a client clock ahead of the
server's); before, it started at offset 0 and needed about ten times the skew to converge, with
Remote Copies extrapolated in the meantime.

Implementation note (C1): liveness counts frames at socket receipt (before the simulator's
delay), so a large simulated latency does not trip the 15 s timeout.

### 7.5 Reconnect and resume (NET-15)

- An unexpected close (not `close()`, not a final refusal) sets `reconnecting`; attempts follow
  `reconnectDelaysMs` then `maxReconnectDelayMs` forever, with `attempt` and `nextAttemptInMs`
  exposed. Each attempt sends `Hello` with the latest Resume Token.
- After `resumeGraceMs` since the drop the client still reconnects but expects `resumed: false`.
- Snapshot state is reset on every Welcome; a full Snapshot follows a resume.
- `Disconnect{ reason: "kicked" | "replaced" }`: status `closed`, `lastError` TAE8106, no reconnect.
  `Disconnect` with other reasons: reconnect path.

Implementation note (C1): `connect()` rejects with TAE8101 when the attempt it started fails
(socket closed, no Welcome within 10 s, a non-final refusal) **and the client keeps
reconnecting** (`status` "reconnecting"). A caller that wants to stop calls `close()`.
`connect()` while "reconnecting" and waiting for the backoff timer starts an attempt at once
(the reconnecting Screen's "Retry now"); while an attempt is in flight it waits for it.
`unauthorized` (retry without the Resume Token) and `jsonDebugDisabled` (switch to MessagePack)
continue the same `connect()`.

Implementation note (review): TAE8101 carries `details.stage` (`RealtimeConnectionStage`,
exported by `@toyart/net`): "open" when the socket never opened (the factory threw, or it closed
or the 10 s handshake timer fired before `open`), "handshake" when it opened and then failed (a
non-final `Refused`, no Welcome in time, a close, a server `Disconnect`, a heartbeat timeout or
`dropConnection()`). The transport's `opened` flag tells them apart.

Implementation note (C1): `lastError` is set on every non-final drop (TAE8101, or TAE8107 for
an undecodable message), cleared by a Welcome (except the TAE8105 of a missed resume), and
cleared by `close()`. `welcome` stays set while "reconnecting" and becomes null on `close()` and
on a final failure; both also forget the Resume Token, the Room and the name table.

Implementation note (C1): `nextAttemptInMs` is milliseconds (the contract's comment says
"Seconds"); it is null while an attempt is in flight. `attempt` counts the scheduled attempts
since the last Welcome (1 for the first after a drop).

Implementation note (C1): if the `accessToken` callback throws, the client logs a warning and
sends the Hello with an empty token (a resume can still succeed). The token is read after the
socket opened, right before the Hello.

Implementation note (C1): `onStatus` listeners run on every observable change: status, `room`,
`welcome`, `encoding`, `lastError` and the start of each attempt, not only on status changes.
`on()` handlers run after the client applied a message to its own state (so a `RoomJoined`
handler sees `client.room`); a throwing handler or listener is logged and does not stop the
others.

Implementation note (C1): incoming frames are decoded by frame type (binary → MessagePack, text
→ JSON), not by the connection's encoding, so the JSON `Refused{ jsonDebugDisabled }` of §4.2 is
read on any connection. A `toServer` message from the server is TAE8107.

### 7.6 Network simulation (NET-20, development)

Outgoing and incoming messages pass a delay line: `due = max(previousDue, now + latency +
uniform(0, jitter) + (lost ? LOSS_RETRANSMIT_MS : 0))`, `lost` with probability `lossPercent/100`
from a `SeededRandom` (seed 0x7e7, so tests are repeatable). Order is always kept; nothing is
dropped. The simulator never delays the local simulation: Prediction (§10.6) makes the own Player
Character respond on the next Frame regardless.

Implementation note (C1): the simulator clamps `latencyMs` and `jitterMs` to 0..60 000 and
`lossPercent` to 0..100 (non-finite → 0); it draws a random number only for a non-zero jitter
or loss; `reset()` restarts the seeded sequence. Both directions share one generator. Loss is
counted in `stats.lossPercent` for messages of both directions while the simulator is enabled.

Implementation note (C1): turning the simulation off never reorders messages already delayed:
the delay line still uses `max(previousDue, now)`.

Implementation note (review): a socket that closes while received frames still wait in the delay
line does not drop them: the transport detaches the socket and its send queue, keeps delivering
the waiting frames when due, and reports the close after the last one, unless a handler already
closed the transport (a `Disconnect{kicked}` or `Refused` sent right before the close).

---

## 8. Rooms and single-player (NET-06, SRV-06, SRV-29)

### 8.1 Behaviour

| Request      | Rooms mode                                                                                            | SinglePlayer mode                                 |
| ------------ | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `ListRooms`  | open, non-private Rooms (optionally of one Level), most Players first, at most 256                    | `RoomList` empty (listing disabled); not an error |
| `CreateRoom` | new Room (`MaxRooms`, TAE8910 `roomLimit`), the Player joins                                          | new private Room with `maxPlayers` 1              |
| `JoinRoom`   | by `roomId` or `joinCode` (TAE8909 `notFound`, TAE8908 `full`)                                        | refused: `singlePlayer` (TAE8911)                 |
| `QuickJoin`  | the open non-private Room of that Level with the most Players and a free seat, else a new public Room | like `CreateRoom`                                 |
| `LeaveRoom`  | Player removed now, its Entities despawned; `RoomLeft{ reason: "left" }`                              | same                                              |

- A connection is in at most one Room. A create/join while in a Room leaves the old one first.
- Seat reservation happens under the Room manager's lock, so concurrent quick joins never exceed
  `maxPlayers` and two quick joins of an empty server land in one Room.
- An Account already present in the Room as another Player (another tab of the same Account)
  replaces it: the older connection gets `RoomLeft{ reason: "replaced" }` and `Disconnect{ reason:
  "replaced", code: "TAE8916" }`.
- Empty Room timeout: a Room with no Players (connected or in grace) for
  `Realtime:EmptyRoomTimeout` (60 s) closes.
- `maxPlayers` = `ToyArt:MaxPlayersPerRoom` (default 8; NET-16).
- RoomJoined comes from the Room's next Tick (≤ one period after the request).

Implementation note (B): joining another Room while in one leaves the old Room silently (no
`RoomLeft`): the old and new Rooms tick on different threads, so a `RoomLeft` could arrive after
the new `RoomJoined`. A join of the Room the Player is already in answers `RoomJoined` again and
sends a full Snapshot.

Implementation note (review): a join applies only while it is the Player's latest reservation.
Every reservation bumps `Player.JoinEpoch` under the Room manager's lock and the `JoinCommand`
carries the value; the Room applies the join through `RoomManager.TryCommitJoin`, which checks the
epoch and runs the Net Id write and the `RoomJoined` under the same lock. A join superseded before
its Room ticked (JoinRoom A, then QuickJoin B before A's Tick) does nothing: no Entity, no
`RoomJoined`, no `Player.NetId` write; the client's superseded request times out. Before this, A
could answer after B and leave the client in A while the server had it in B. A Room also sends no
Snapshot to, and applies no owned update (so no Correction) from, a member whose `Player.Room` is
already another Room. A Snapshot built before a reservation can still be enqueued just after it;
the window is one Snapshot build.

Implementation note (review): after a Room switch the client keeps sending owned updates with the
old Room's Net Id and Level until `RoomJoined` arrives, and Net Ids restart at 1 in every Room. A
member that joined from another Room therefore starts unsynced (`RoomMember.Synced` false): its
owned updates are dropped without TAE8906 or a metric until one carries a state with its own Net
Id and this Room's Level (the first update after `RoomJoined` always reports the Level). A
member that joined from no Room is synced at once (nothing can be in flight). Consequence: after a
switch, the Player Character is placed only once the client reports the new Room's Level; a Game
that joins a Room of another Level without loading that Level is not placed until it does.

Implementation note (B): when a resume races the end of the grace window in the Room (the Room
already removed the member), the Room answers `RoomLeft{ requestId: 0, reason: graceExpired }` to
the new connection.

Implementation note (B): `RoomRefusalReason.busy` is never sent in M09.

Implementation note (B): one Account cannot hold many Rooms. Each Room records the Account that
created it and whether any other Account ever held a seat. `CreateRoom`, and `QuickJoin` when it
would open a Room, are refused with `roomLimit` (TAE8910) while another open Room created by the
same Account has had no other Account and still seats a connected Player of that Account (a second
tab). The Room the requesting Player is in does not count. A Room whose seats become empty and that
no other Account ever joined closes at once (leave, or moving to another Room), without waiting
for `EmptyRoomTimeout`; a `LeaveRoom` that closes it is answered by the Room manager directly.
Rooms that had other members, and Players in the grace window (who keep their seat), keep the 60 s
timeout. A Player in the grace window does not block its Account from opening a new Room, so a
reload without resume still works.

Implementation note (B): `RoomInfo.players` in `RoomList`, `Welcome` and quick-join ranking counts
reserved seats; `Snapshot.players` and `RoomJoined.room.players` count the Room's members (Players
in the grace window included). They differ only while a join or leave is in the inbox.

Implementation note (B): `RoomManager.PostOwnedUpdate`, `OnDisconnected` and `OnResumed` are
static (they only post to the Player's Room).

Implementation note (C1): requests waiting when the connection drops (or when `setEncoding`
reconnects) are rejected with TAE8104 `details.reason: "connectionLost"` (a reason value the
contract does not list); on `close()` and final failures they are rejected with TAE8111.

Implementation note (C1): `joinRoom({ joinCode })` trims and upper-cases the code before
sending. `leaveRoom()` while connected and not in a Room resolves without a request.

Implementation note (C1): `RoomJoined` and `RoomLeft` change `room` also when their
`requestId` is 0 or unknown (server-initiated). The name table is cleared on `RoomJoined`
(then filled from it), `RoomLeft`, a Welcome that does not resume, `close()` and final
failures; a resumed Welcome keeps it (the full Snapshot resends the entries, which are
idempotent). An id seen again takes the new name.

Implementation note (C1): a resumed Welcome keeps `room.joinedServerTick` from the original
join.

### 8.2 Player and Player Character records (NET-27 groundwork)

On join the Room creates a server Entity: `netId` (per Room, from 1), `Owner` = the Player id,
`Prefab` = "" , no transform ("unplaced"); `RoomJoined.playerNetId` names it. It is not sent to
other connections until the Owner's first `OwnedUpdate` places it (exempt from the teleport check,
once). On `LeaveRoom` it is despawned at once; on a dropped connection after the grace window
(`RoomLeft{ reason: "graceExpired" }` is not sent: the connection is gone).

---

## 9. Server (SRV-04, SEC-13, SRV-05, NET-18, SRV-27, SRV-34, SRV-17, SEC-07, SEC-04)

### 9.1 Endpoint and origin (SRV-04, SEC-13)

- `MapToyArtEngine` now calls `UseWebSockets()` in every environment (Development keeps the HMR
  proxy working) and maps `GET /ws` (`AllowAnonymous`; authentication is the Hello). The path is
  `RealtimeEndpoints.Path = "/ws"`.
- Non-upgrade requests to `/ws` answer 400 problem TAE8903.
- Origin: an `Origin` header that is neither the request's own origin (scheme, host and port from
  the request, after forwarded headers) nor in `Realtime:AllowedOrigins` (exact strings, case-
  insensitive) → 403 problem TAE8901, logged, before the upgrade. No `Origin` header → allowed.
  Development additionally allows `Dev:ViteUrl`'s origin (Vite alone on 5173 has no `/ws`, but a
  Game page served by Vite may point `serverUrl` at the DevHost).
- Subprotocol: `toyart-msgpack` or `toyart-json` must be offered (400 TAE8903 otherwise); the
  server accepts with the offered one.

Implementation note (B): the origin check runs before the upgrade check, so a plain `GET /ws`
from a foreign origin answers 403 TAE8901 (not 400). Origins compare scheme, host and port with
default ports made explicit (`https://localhost` equals `https://localhost:443`).

### 9.2 Connections

```csharp
// internal; one per WebSocket
sealed class RealtimeConnection
{
    string Id { get; }                 // "c" + 12 random base32 chars
    RealtimeEncoding Encoding { get; } // MessagePack | Json
    Player? Player { get; }
    ValueTask SendAsync(IProtocolMessage message);  // control messages; never dropped
    bool TryEnqueueSnapshot(Snapshot snapshot);     // false when the queue is past half
}
```

- Receive loop: accumulates frames up to `MaxMessageBytes` (§4.3), decodes, validates, applies the
  per-connection rate limit (token bucket `MaxMessagesPerSecond` = 120/s, burst 240; excess messages
  are dropped and counted; excess for 2 s straight → `Disconnect{ rateLimited, TAE8913 }`), then
  dispatches: `Hello` (handshake), `Ping` (answered directly), Room requests (to the Room manager),
  `OwnedUpdate` (posted to the Room's inbox). Anything before a successful `Hello` other than `Hello`
  is malformed.
- Send loop: one bounded channel (capacity 64, TUNED) drained in order, encoded with the
  connection's encoding.
- Timeouts: no Hello within `HelloTimeout` (5 s) → `Refused{ helloTimeout, TAE8903 }` and close;
  no message for `Timeout` (15 s) → `Disconnect{ timeout }` and close.
- Close: the Player enters the grace window (§8.2); the Room marks it disconnected.

Implementation note (B): `Disconnect` for `timeout` and `serverShutdown` carries an empty `code`
(the contract names no code for them). `Refused serverFull` uses TAE8903 and is sent right after
the upgrade (before `Hello`), when the connection count is over `MaxConnections`.

Implementation note (B): the send queue is one unbounded channel with a pending counter instead
of a bounded channel of 64: `TryEnqueueSnapshot` refuses at 32 pending (half of the TUNED 64), and
control messages are always queued, so a Room's tick thread never blocks and nothing but Snapshots
is ever skipped. A stuck client is caught by the slow-consumer timeout.
(Review: a client that stops reading blocks the real connection's `SendAsync`; the slow-consumer
`Disconnect` only queues a close, so the close deadline below is what ends that connection.)

Implementation note (B): close statuses: refusals, `malformedMessage`, `rateLimited` and
`slowConsumer` 1008; too large 1009 (no `Disconnect` message, nothing decoded); `timeout`,
`kicked`, `replaced` 1000; `serverShutdown` 1001. After the close frame the peer gets 2 s to answer
before the socket is aborted.

Implementation note (review): queuing a close also arms the abort at `CloseDeadline` (2 × 2 s:
flushing the queue, then the handshake), and the watchdog keeps running while closing and aborts
at the same deadline. A peer that stops reading blocks `SendAsync`; without the deadline the close
entry waited behind that send forever and the connection kept its `MaxConnections` slot and its
Player. Cancelling the abort token unblocks the send and the receive.

Implementation note (B): the rate limit runs after decoding (contract order) and counts every
message, `Hello` and `Ping` included. "Over the limit for 2 s straight" means: from the first
dropped message until an accepted message leaves the bucket at least half full (a client that
keeps sending faster than the rate never refills to half).

Implementation note (B): also malformed (TAE8905, close 1008): a second `Hello`, a `toClient`
message, and an `OwnedUpdate` whose `playerId` is not the connection's Player (path
`OwnedUpdate.playerId`, §9.8 step 1). Decode failures of the JSON form use the same handling.

### 9.3 Handshake and resume

- Version: `Hello.protocolVersion != ProtocolInfo.Version` → `Refused{ versionMismatch, "TAE8902",
  serverProtocolVersion }`, close 1008, log information (not a warning: old tabs are normal).
- Authentication: a non-empty `resumeToken` that matches a live Player session (within grace,
  single use) authenticates and resumes; otherwise the `accessToken` is validated with the existing
  `AccessTokens.Validate` (the Account must still exist); neither → `Refused{ unauthorized,
  "TAE8903" }`.
- `Welcome`: `playerId` is per process, from 1 (a resumed connection keeps its Player id);
  `resumeToken` is 32 random bytes base64url, stored hashed, rotated on every Welcome;
  `heartbeatMs`, `timeoutMs`, `resumeGraceMs`, `tickRateHz`, `chunkSizeMeters`, `maxMessageBytes`,
  `maxComponentBytes` from options; `mode` from `Realtime:Mode`; `room` and `playerNetId` when
  resumed into a Room.
- Server full: more than `Realtime:MaxConnections` (default 1000) open connections → `Refused{
  serverFull }`.

Implementation note (B): the handshake also refuses an Access Token whose Session is revoked (the
same check as the HTTP authentication handler), besides `AccessTokens.Validate` and the Account.
A non-empty but dead Resume Token falls back to the Access Token (a new Player, `resumed: false`).

Implementation note (B): a resume onto a Player whose old connection is still open (half-open
socket) aborts the old connection without a message; its close does not start a grace window.

Implementation note (B): resume tokens of Players outside any Room expire by wall time in the
registry; Players in a Room expire on the Room's Tick clock (`Player.TryExpire` under a lock
decides races with a concurrent resume). The registry sweeps dead tokens at most once a second.

Implementation note (B): `toyart-json` on a server without JSON debug mode: the upgrade is
accepted with `toyart-json`, `Refused jsonDebugDisabled` is sent as JSON text, then close 1008.

### 9.4 Options (`ToyArt:Realtime`)

| Key                           | Default    | Meaning                                                    |
| ----------------------------- | ---------- | ---------------------------------------------------------- |
| `Mode`                        | `Rooms`    | `Rooms` or `SinglePlayer` (SRV-29)                         |
| `MaxRooms`                    | `100`      | Open Rooms per process                                     |
| `MaxConnections`              | `1000`     | Open realtime connections                                  |
| `EmptyRoomTimeout`            | `00:01:00` | Close a Room with no Players after this                    |
| `ResumeGrace`                 | `00:01:00` | Keep a dropped Player this long                            |
| `HelloTimeout`                | `00:00:05` |                                                            |
| `HeartbeatInterval`           | `00:00:05` | Sent to clients in Welcome                                 |
| `Timeout`                     | `00:00:15` | Silence before either side closes                          |
| `MaxMessageBytes`             | `65536`    | Largest client message                                     |
| `MaxMessageDepth`             | `12`       | Nesting limit                                              |
| `MaxMessagesPerSecond`        | `120`      | Per connection (burst twice that)                          |
| `MaxComponentBytes`           | `4096`     | Largest opaque Component blob (SRV-34)                     |
| `AllowedOrigins`              | `[]`       | Extra browser origins for `/ws`                            |
| `AllowJsonDebug`              | null       | null: Development only                                     |
| `SlowConsumerTimeout`         | `00:00:05` | Skipped Snapshots for this long → disconnect               |
| `Validation:MaxSpeed`         | `50`       | m/s, before tolerance (TUNED; falls and dashes stay under) |
| `Validation:SpeedTolerance`   | `1.25`     | factor                                                     |
| `Validation:SpeedSlack`       | `0.5`      | m added per update                                         |
| `Validation:TeleportDistance` | `10`       | m in one update that counts as a teleport                  |
| `Validation:ClientTeleports`  | `Allow`    | `Allow` (rate-limited) or `Deny`                           |
| `Validation:TeleportCooldown` | `00:00:01` | Minimum time between flagged teleports                     |
| `Validation:MaxAltitude`      | `2000000`  | m; `                                                       |

The existing `MaxPlayersPerRoom`, `TickRateHz` and `ChunkSizeMeters` are used as documented since
M00. The validator adds every problem to TAE8503 (non-positive numbers and spans, unknown `Mode`,
`AllowedOrigins` entries that are not absolute `http(s)://host[:port]` origins).

Implementation note (B): `Realtime:Mode` and `Realtime:Validation:ClientTeleports` are strings
(`RealtimeOptions.RoomsMode`/`SinglePlayerMode`, `RealtimeValidationOptions.AllowTeleports`/
`DenyTeleports`, case-insensitive), not enums, so an unknown value is a TAE8503 problem instead of
a configuration binder exception.

Implementation note (B): extra TAE8503 rules so `Welcome` can always carry the values:
`TickRateHz` at most 240, `ChunkSizeMeters` a whole number (sent as int32),
`MaxMessageBytes` at least 1024, `MaxMessageDepth` 2–256 (`ProtocolLimits`' range),
`MaxComponentBytes` 1–4096, `HeartbeatInterval` at least 100 ms, `Timeout` at least 1 s.

### 9.5 Tick loop (SRV-05, NET-18)

```csharp
internal sealed class Room
{
    // Called by the tick loop; tests call it directly.
    void Tick(long serverTimeMs);
}
```

Each Tick, in order: drain the inbox (joins, leaves, owned updates in arrival order, disconnects,
resumes); expire grace windows; build and enqueue Snapshots (§9.7); bump the tick counter. The loop
waits for absolute deadlines (`start + n × 1000/TickRateHz` ms) with an injectable `TimeProvider`;
more than 5 periods late resets the schedule and increments the late-tick counter. Durations go to
the `toyart.room.tick.duration` histogram. A Room's loop stops when the Room closes or the host
stops (every connected client gets `Disconnect{ serverShutdown }` on host stop, best effort within
2 s).

Implementation note (B): `TickSchedule` (internal) holds the absolute-deadline arithmetic, so
`TickLoopTests` cover it without timers; the loop itself is tested with a manual `TimeProvider`.
A Tick that throws is logged (error) and the loop goes on.

### 9.6 Entity store (SRV-27, SRV-34)

```csharp
internal sealed class ServerEntity
{
    uint NetId; int OwnerPlayerId; string Prefab; string Level;
    NetTransform? Transform;   // null = unplaced
    NetVector Velocity;
    Dictionary<int, ComponentState> Components; // componentId → (byte[] Data, uint ChangedTick)
    uint TransformChangedTick; uint LevelChangedTick; uint SpawnTick;
    long LastAcceptedTimeMs; long LastTeleportTimeMs;
}
```

- Component blobs are never decoded. A blob larger than `MaxComponentBytes` (the schema's 4096 cap
  is the hard limit; the option may only lower it) is dropped with a TAE8912 warning; the rest of the
  update applies. An unknown `componentId` (not in the Room's table) is dropped the same way.
- The Room's Component name table: ids from 1 in order of first declaration (`CreateRoom`/
  `JoinRoom`/`QuickJoin` `components`), at most 4096 names; names follow `^[a-z][A-Za-z0-9]{0,63}$`
  (invalid names are skipped with a warning).

Implementation note (B): `ServerEntity` stores the transform and velocity as value records
(`TransformState?`, `VelocityState`) instead of the generated `NetTransform`/`NetVector` classes,
so baselines compare by value; the component map is `Dictionary<int, ComponentState>` as specified.

Implementation note (review): an Entity holds at most 64 Components (`Room.MaxComponentsPerEntity`,
the item limit of `EntitySpawn.components` and `EntityUpdate.components`). A blob for a new id on
an Entity that already holds 64 is dropped with TAE8912 ("the Entity already holds 64
Components"); a stored id can still change. Without the cap one member made every Snapshot that
spawned its Entity unencodable for everyone else. Such a drop also counts
`toyart.realtime.rejected{reason=tooManyComponents}`, a reason added to the §14 tag list. Each
Snapshot is also checked with `ProtocolValidation.Validate` before it is enqueued; an invalid one
is logged, not sent, and resets the member's baseline instead of committing it.

Implementation note (B): each Account adds at most 64 entries to a Room's Component name table
(`Room.MaxNamesPerAccount`, the most one join request carries), counted over the Room's whole life,
leaving and joining again included. Names already in the table cost nothing; names over the cap are
skipped with the invalid-name warning. Without it one member filled the 4096 entries by joining
its own Room again.

### 9.7 Snapshots

Per member connection the Room keeps the baseline it last enqueued: known net ids with their
transform, velocity, level and per-Component change ticks, plus the table size sent. Each Tick:
`spawns` for placed Entities not in the baseline (all their blobs), `updates` for changed fields
(`transform`/`velocity` when different from the baseline, `level` on change, changed blobs,
removed ids), `despawns` for baseline ids gone, `componentNames` for table entries beyond the sent
size. Owners receive neither spawns nor updates of their own Entities (only Corrections). A
Snapshot with nothing in it is still sent (clock and
interpolation timing), at the tick rate. `full: true` (spawns for everything, no baseline) after
join and resume. If `TryEnqueueSnapshot` fails the baseline is kept; skips for
`SlowConsumerTimeout` → `Disconnect{ slowConsumer, TAE8914 }`.

Implementation note (B): a full Snapshot carries the whole Component name table (as
`RoomJoined` does), so a client can rebuild its table after a resume; deltas carry only new
entries.

Implementation note (review): the Room validates every built Snapshot with
`ProtocolValidation.Validate` before `TryEnqueueSnapshot`. A Snapshot that breaks the schema is
logged (error), not sent and not committed; the member's baseline is reset, so it gets a full
Snapshot once the store is valid again. A Snapshot that cannot be encoded never becomes a baseline.

### 9.8 Validation (SRV-17, SEC-07)

For each `OwnedEntityState` of an `OwnedUpdate` (in order):

1. `playerId` must be a Player of this connection, else the whole message is malformed (§4.3).
2. Unknown `netId` → dropped silently (it may have just been despawned). Known but `Owner !=
   playerId` → **dropped and logged** (warning TAE8906 with connection, Player, net id and Owner,
   at most one log line per connection and net id per 10 s; counter `toyart.realtime.rejected`
   reason `notOwner`).
3. Unplaced Entity: accept the transform as the placement; done.
4. `|y| > MaxAltitude` → Correction `outOfBounds`.
5. `d = distance(new, last accepted)` in metres, `dt = clamp(now − LastAcceptedTimeMs, 50 ms, 1 s)`.
   If `teleport` is set and `ClientTeleports = Allow` and the cooldown passed: accept, log debug,
   set `LastTeleportTimeMs`. Otherwise if `d > TeleportDistance` and `d > MaxSpeed·dt·Tolerance +
   Slack`: Correction `teleport`. Otherwise if `d > MaxSpeed·dt·Tolerance + Slack`: Correction
   `speed`.
6. A Correction sends `Correction{ netId, clientSeq, reason, transform/velocity = last accepted }`
   to the Owner, logs TAE8907 (information, rate-limited like TAE8906), counts
   `toyart.realtime.corrections` by reason, and ignores the rest of that Entity's state in this
   message. Accepted updates set the transform, velocity, level, prefab (first time only), blobs and
   `LastAcceptedTimeMs`.

Implementation note (B): blobs over `MaxComponentBytes` are counted as
`toyart.realtime.rejected{reason=componentTooLarge}`; blobs with an id outside the Room's table are
logged (TAE8912) but not counted, because the contract's tag list has no value for them.

Implementation note (B): a 4097-byte blob never reaches a Room: the schema's `bytes(4096)` makes
the decoder refuse the whole message (TAE8905). TAE8912 for size happens when `MaxComponentBytes`
is below 4096; `ComponentBlobTests` covers the wire case, the option case and the in-Room case.

Implementation note (B): the sanity checks use the Tick's server time for `dt` (deterministic and
testable through `Room.Tick`), clamped to 50 ms–1 s. A teleport-flagged update is judged before the
distance checks; the first placement (step 3) is not altitude-checked, following the step order.

Implementation note (B): the TAE8906/TAE8907 log limit (once per 10 s per code and Net Id) is kept
per Room member, so it survives a resume of the same Player.

Implementation note (review): TAE8912 uses the same log limit (once per 10 s per member, code and
Net Id; the counter still counts every oversized blob, and unknown ids stay uncounted as above). A
Net Id that appears more than once in one `OwnedUpdate` is applied once (its first state); the
repeats are skipped silently.

Implementation note (review, §9.8 step 5): the speed allowance is per Entity and Tick, not per
state. `d` is measured from the step origin (`ServerEntity.StepStartTransform`: the transform
accepted before the current Tick) and `dt = clamp(now − StepStartTimeMs, 50 ms, 1 s)`, so every
state accepted for the Entity in one Tick, from any number of messages, shares one 50 ms floor and
one `Slack`. The first accepted state of a Tick records the origin; a placement or an accepted
teleport starts a new origin at its target. The teleport check uses the same `d`. Before this,
each message in a Tick earned 3.625 m on its own, so about six messages per Tick (within the rate
limit) moved a Player Character about 435 m/s past the 62.5 m/s limit. Two updates in one Tick
that together move within the allowance still pass.

Implementation note (ADR 0096, §9.8 step 5): the speed allowance is tested before the teleport
hint. A move with `d ≤ MaxSpeed·dt·Tolerance + Slack` is accepted as plain movement, flagged or
not: it neither sets `LastTeleportTimeMs` nor starts a new step origin. Only a flagged move beyond
the allowance is a client teleport (accepted when `ClientTeleports = Allow` and the cooldown
passed, which starts the cooldown); otherwise it is judged like any update. Since the first update
after every Welcome carries the hint (M13 contract, large-coords fix), a resume used to spend the
1 s cooldown however little the Player had moved, and a real teleport right after it was corrected
back (TAE8907). Nothing accepted before is refused now.

---

## 10. Client replication (NET-08, NET-10, NET-12, NET-13)

### 10.1 Components and Resources (`@toyart/net`)

```ts
export const NetEntity: ComponentDefinition; // "netEntity": { netId: integer ≥ 1, owner: integer ≥ 0, prefab: string }
export const NetRemote: ComponentDefinition; // "netRemote": {} marker on copies this client does not own
// both: authored: false, persist: false
export const NetTime: ResourceDefinition; // "netTime": { serverNowMs: number, renderTimeMs: number, connected: boolean }
```

Module augmentation adds `netEntity`, `netRemote` to `ComponentTypes` and `netTime` to
`ResourceTypes`.

Implementation note (C2): `exports.ts` exports exactly the §10 names plus
`TELEPORT_HINT_DISTANCE_M` (named in §10.6). The other TUNED defaults
(`DEFAULT_INTERPOLATION_DELAY_MS`, `DEFAULT_EXTRAPOLATION_LIMIT_MS`,
`DEFAULT_CORRECTION_SMOOTHING_MS`, `DEFAULT_CORRECTION_SNAP_DISTANCE`,
`INTERPOLATION_BUFFER_SIZE` = 32) live as named constants in `replication_types.ts` but are not
exported. The `netTime` value type (`NetTimeState`) is not exported either; `ResourceTypes.netTime`
carries it.

Implementation note (C2): `netEntity.netId` has `default: 1` (the field's `min` is 1; `0` would
fail validation when `ensure` creates it); `owner` defaults to 0, `prefab` to "" (max 128).

### 10.2 Plugin

```ts
export interface RemoteSpawn {
  readonly netId: number;
  readonly ownerPlayerId: number;
  readonly prefab: string; // "" when the Owner reported none
  readonly level: string;
  readonly position: Readonly<Vec3>;
  readonly rotation: Readonly<Quat>;
}

export interface ReplicationOptions {
  readonly client: RealtimeClient;
  /** Replicated Component names besides `transform` (each must be registered: TAE8108). */
  readonly replicate: readonly string[];
  /** The local Player Character, or null (engine: the Entity with `playerInput` and `transform`). */
  readonly findPlayerCharacter: (world: World) => EntityId | null;
  /** The current Level key ("" when none). */
  readonly currentLevel: (world: World) => string;
  /** Prefab reported for the Player Character: its `prefabInstance.prefab`, else this, else "". */
  readonly playerPrefab?: string;
  /** Builds a remote copy; default: §10.3. */
  readonly spawnRemote?: (world: World, spawn: RemoteSpawn) => EntityId;
  /** Components removed from default remote copies, added to the defaults (§10.3). */
  readonly remoteStrip?: readonly string[];
  /** Moves an owned Entity to a corrected pose (engine: physics teleport). Default: writes transform. */
  readonly applyCorrection?: (
    world: World,
    entity: EntityId,
    position: Vec3,
    rotation: Quat,
  ) => void;
  readonly interpolationDelayMs?: number; // default 100 (TUNED, two server Ticks at 20 Hz)
  readonly extrapolationLimitMs?: number; // default 250
  readonly correctionSmoothingMs?: number; // default 100
  readonly correctionSnapDistance?: number; // default 2 m
}

export const DEFAULT_REMOTE_STRIP: readonly string[]; // ["playerInput", "characterIntent", "characterController", "atSpawnPoint"]
export const DEFAULT_REPLICATED: readonly string[]; // ["characterState"]

/** Plugin "net" with the Systems of §10.5. */
export function createReplicationPlugin(options: ReplicationOptions): Plugin;
/** The replication state of a World (for engine glue, overlay and automation). */
export function replicationOf(world: World): ReplicationView | null;

export interface ReplicationView {
  readonly ownedNetIds: readonly number[];
  readonly remoteCount: number;
  entities(): readonly ReplicatedEntityInfo[];
}
export interface ReplicatedEntityInfo {
  readonly netId: number;
  readonly owner: number;
  readonly remote: boolean;
  readonly entity: EntityId | null; // null while not materialized (other Level)
  readonly level: string;
  readonly position: Vec3;
  readonly rotation: Quat;
}
```

Implementation note (C2): replication relies on the realtime client (C1) dispatching
`Welcome`, `RoomJoined`, `RoomLeft`, `Snapshot` and `Correction` to `on(...)` handlers, setting
`room` before or when it dispatches `RoomJoined`, and on `components.idOf`/`nameOf` covering the
table entries of `RoomJoined.componentNames` and every Snapshot's `componentNames`.

Implementation note (C2): while writing the fake client, a class _method_ `on<T>(...)` was not
assignable to `RealtimeClient["on"]` (TS2416: the `Extract<…>["data"]` handler parameter does not
relate across the two generic signatures). The fake declares `readonly on: RealtimeClient["on"] =
(type, handler) => …` instead; C1's real client may hit the same error.

### 10.3 Remote copies

- Default `spawnRemote`: if `prefab` is non-empty and loaded → `spawnPrefab(world, prefab, { at:
  position, rotation })`; else if a local Player Character exists → a clone of its Components
  (`copyData` each, children not cloned); else a warning TAE8110 once and a `transform`-only Entity.
  Then, on the root: remove `DEFAULT_REMOTE_STRIP` + `remoteStrip`; if a `characterController` was
  removed, add `rigidBody{ kind: "kinematicPosition" }` and a capsule `collider` of the
  controller's `height` and `radius` on its `layer`; add `netEntity`, `netRemote`.
- A custom `spawnRemote` gets the same post-processing for `netEntity`/`netRemote` only.
- Remote Entities of another Level are not materialized (kept as data, `entity: null`); a Level
  change materializes or removes them at the next Tick.
- A materialized remote Entity despawned by anything but net (a Level reload, Edit Mode) is
  re-materialized at the next Tick from the last state while its Level matches (in Edit Mode Ticks
  are held, so the Edit State never contains copies).

Implementation note (review): a World the editor edits in place (no Level, or a document it could
not fetch) is not reloaded at Edit Mode entry, so the editor despawns every `netRemote` Entity
itself (`despawnRemoteCopies` in `packages/editor/src/session/test_run.ts`) when Edit Mode begins
and again before a Test Run dumps the World. A dump would drop the `persist: false` markers and
restore the copies as plain Entities next to fresh ones. The replication records stay; the next
Tick materializes one copy per record again.

Implementation note (C2): the strip and the kinematic capsule are applied by a query hook on
`netRemote` (`onEntityAdded`, at the phase-end flush), because the default copy is spawned inside
`net.receive` and is pending until the flush (`spawnPrefab` returns only an EntityId). The
Prefab path passes `netEntity`, `netRemote` and the last received replicated Component data as
the root `patch`; the clone and bare paths put them in the spawn data. Physics Components are
added only when registered (`rigidBody`, `collider`); the capsule takes `height`, `radius` and
`layer` from the removed `characterController`.

Implementation note (C2): a clone of the local Player Character copies every root Component
except `uid` (Stable IDs must stay unique), `name` (so `findByName` keeps finding the local one),
`parent`, `prefabInstance`, `netEntity` and `netRemote`; then the strip removes
`DEFAULT_REMOTE_STRIP` + `remoteStrip`.

Implementation note (C2): a custom `spawnRemote` copy gets `netEntity`/`netRemote` and the last
received replicated data at the next Tick (when it is live), and is never stripped.

Implementation note (C2): "loaded" Prefab (§10.3) means `world.resource("prefabs").has(prefab)`;
without the world Plugin (no `prefabs` Resource) the Prefab path is skipped.

Implementation note (C2): a copy is materialized when the record's Level equals
`currentLevel(world)` exactly ("" matches only ""). Received blobs are applied only for names in
`replicate` (a Remote Copy never takes a Component this Game does not replicate); a blob that
does not decode is logged as a warning (no TAE code: TAE8109 is about sending) and ignored.

Implementation note (C2): a full Snapshot (join, resume) drops records it does not list. A spawn
for a known Net Id with a different Owner or Prefab rebuilds the copy. The own `playerNetId` in a
Snapshot is ignored (Owners never get their own Entity, §9.7; this is defensive).

### 10.4 Component blobs

`encodeComponentData(def, data, { purpose: "save", refOf: uid-or-null }, problems)` →
`encodeValue` → bytes. More than `welcome.maxComponentBytes` → the Component is skipped with a
warning TAE8109 (once per Component name per Entity). Receivers decode with `decodeComponentData`
(references resolved through `uid`; unknown references become `null`) and write the data with
`world.ensure`. Owners send a blob when its bytes differ from the last sent bytes.

Implementation note (C2): "reused writer" (§10.5): one `MessagePackWriter` per World encodes
every blob, and a blob's bytes are copied only when they differ from the last sent bytes. The
`OwnedUpdate` message objects themselves are new per send, because the realtime client may queue
them (simulator delay, coalescing); allocation while in a Room is allowed (invariant 8 covers
offline only).

Implementation note (C2): a blob that cannot be encoded (schema problems such as NaN, a value
`encodeValue` refuses, or bytes over `Welcome.maxComponentBytes`) is skipped with TAE8109 once per
Component name per owned Entity record. A replicated Component name missing from the Room's table
(`components.idOf` undefined) is skipped silently.

Implementation note (C2): an `OwnedUpdate` stays within `Welcome.maxMessageBytes` (the server
closes a larger one with 1009). Blobs and removed ids are added against a byte budget: the limit
minus an upper bound for the rest of the message (1024 bytes for MessagePack, 2048 for JSON), each
blob costing its data plus 16 bytes (JSON: base64 plus 48), each removed id 6 bytes (JSON 8). The
first changed blob or removal that does not fit ends the collection for this send; it is not
recorded as sent, so it goes out with a later send. A blob that does not fit even an otherwise
empty update is skipped with TAE8109 once per Component name.

### 10.5 Systems (plugin `net`)

| System            | Phase      | Order                                                | Work                                                                                                                               |
| ----------------- | ---------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `net.clock`       | `input`    | first                                                | `netTime.serverNowMs = clock.serverNow()`, `renderTimeMs = serverNow − interpolationDelayMs`, `connected`                          |
| `net.receive`     | `preTick`  | Label `netReceive`                                   | Applies queued Snapshots and Corrections (in arrival order); registers the local Player Character (`netEntity` with `playerNetId`) |
| `net.interpolate` | `preTick`  | after `net.receive`                                  | Writes remote copies' `transform` at `renderTimeMs` (+ `ctx.time` progress inside the Frame)                                       |
| `net.correct`     | `preTick`  | after `net.interpolate`                              | Applies pending Correction smoothing steps through `applyCorrection`                                                               |
| `net.send`        | `postTick` | Label `netSend`, after every other `postTick` System | At most `tickRateHz` per second: one `OwnedUpdate` for every owned Entity (reused writer)                                          |

Received messages are queued by the client callbacks and consumed only by `net.receive`, so World
changes happen inside Ticks. All of them return at once when the client is not in a Room.

Implementation note (C2): `net.clock` (phase `input`) is not ordered before the other `input`
Systems: only Tick Systems read `netTime`, so its place inside `input` does not matter, and core
has no "first" label. `net.send` carries the labels `netSend` and `phaseEnd` (core's trailing
label), so it runs after every postTick System that is not itself `phaseEnd` (render's snapshot
is; their relative order is registration order and does not matter).

Implementation note (C2): `netTime.connected` is `status === "connected"` while in a Room. Outside
a Room `net.clock` only clears `connected` and leaves the two times as they were.

Implementation note (C2): "+ `ctx.time` progress inside the Frame" (§10.5 `net.interpolate`):
`net.clock` records `time.tick` at the start of the Frame (private replication state, written in
the frame phase), and each Tick samples at `renderTimeMs + (tick − frameStartTick) ×
fixedDelta`. The first Tick of a Frame shows `renderTimeMs` itself.

Implementation note (C2): the send rate ("at most `tickRateHz` per second") is measured in
simulated time: an accumulator of `ctx.dt` per postTick, one update per `1000 / tickRateHz` ms
(every 3rd Tick at 60 Hz / 20 Hz), so it is deterministic and reads no clock. The first update
after registration goes out at once. Nothing is sent while `status !== "connected"`.

Implementation note (C2): received messages are queued by the client callbacks with two extra
markers in the same queue: `RoomJoined`/`RoomLeft` (drop everything of the old Room: copies,
records, the owned registration, a pending Correction) and `Welcome` (send Level, Prefab and
every blob again, since the server's baseline was reset). With no Room, `net.receive` drops the
queue and cleans up once. The queue is not capped: while Ticks are held (Edit Mode, a Level
switch) Snapshots accumulate (20 per second) and are applied in order at the next Tick.

Implementation note (review): the queue is capped after all. It holds at most
`MAX_QUEUED_SNAPSHOT_SECONDS` (2 s, TUNED) × `tickRateHz` Snapshots; a background tab (no
`requestAnimationFrame`, so no Ticks), Edit Mode or a pause would otherwise grow it without bound
(about 72 000 Snapshots per hour) and apply all of them in one Frame. Past the cap Snapshots and
Corrections are dropped and `needsResync` is set; the markers still queue in order. The next
`net.receive` handles only the markers, removes the Remote Copies and their records (the owned
registration stays) and calls `client.dropConnection()`: the resume brings a Welcome and then a
full Snapshot, which rebuilds the copies at the latest state. The reconnect takes the first
backoff step (1 s) and sets `lastError` to TAE8101. The lighter alternative, folding older delta
Snapshots into the records without World writes, was not taken.

Implementation note (review): after a Correction the server has discarded the corrected update's
Level, Prefab, blobs and removals, so `beginCorrection` marks them unsent (`sentOnce = false`,
the blob baseline cleared) while keeping the corrected position as the teleport reference. The
next update carries Level, Prefab, every current blob, and every replicated Component of the
Room table the Entity lacks in `removedComponents` (`OwnedRecord.resendRemovals`; the server
ignores ids it does not store). A Welcome and a new Player Character under the same Net Id set
`resendRemovals` too.

Implementation note (review): when the Player Character is a new Entity under the same Net Id
(a Level reload or switch despawns the old one), the new owned record takes over the old one's
position reference (`hasLastPosition`, `lastPosition`, `lastSentElapsed`), so the first update
from a far spawn point carries the teleport hint instead of earning a Teleport Correction. Level,
Prefab and every blob are sent again; a Welcome still clears the reference.

Implementation note (C2): the velocity sent is `characterState.velocity` when the Entity has
`characterState`, else `rigidBody.velocity`, else derived from the position change since the last
update (zero on the first update and on a teleport hint).

Implementation note (C2): the reported Prefab is `prefabInstance.prefab` only for an instance
root (`path === ""`), else `playerPrefab`, else "". It is also stored in the local `netEntity`.

### 10.6 Prediction and reconciliation (NET-12)

- The Owner simulates its Entities with the normal Systems; nothing waits for the server.
- `net.send` sets `teleport: true` when the owned Entity moved more than
  `TeleportDistance`-equivalent `TELEPORT_HINT_DISTANCE_M = 5` (TUNED) since the last sent update.
- A Correction: error `e = corrected − current`. `|e| > correctionSnapDistance` → `applyCorrection`
  once with the corrected pose. Otherwise the error is applied in equal steps over
  `correctionSmoothingMs` worth of Ticks (6 at 60 Hz), each through `applyCorrection` with the
  current position plus the step. Velocity is set from the Correction when the Entity has
  `characterState`. A newer Correction replaces a pending one.

Implementation note (C2): after a Correction the corrected position becomes the reference for the
teleport hint, so a snap back does not flag the next update as a teleport.

Implementation note (ADR 0096): the server spends the teleport cooldown only on a flagged move
beyond its speed allowance (§9.8), so a hint on a short move, such as the first update after a
Welcome, costs nothing.

### 10.7 Interpolation (NET-13)

- Per remote Entity: a ring buffer of the last 32 states (server time, position, rotation,
  velocity). At `renderTimeMs` the two bracketing samples are interpolated (position lerp, rotation
  slerp). Past the newest sample: extrapolate with its velocity up to `extrapolationLimitMs`, then
  hold. Before the oldest: hold the oldest.
- The rendered motion is the Tick transform plus render's existing between-Tick interpolation; the
  e2e jitter check (§15.1) measures the Tick transforms.

Implementation note (C2): interpolation adds a hold state when the newest state is more than
1.5 server Ticks older than a new one (the server sends no transform while an Entity stands
still): a copy of the newest pose at `newTime − 1.5 Ticks` with zero velocity, so motion after an
idle period starts when it really started instead of being spread over the whole gap.

Implementation note (D): the hold state is added only when the copy's last velocity was below
1 cm/s (`STILL_SPEED_SQ` in `snapshot_apply.ts`). A moving Owner whose updates miss a server Tick
(an Owner Frame longer than 50 ms sends two updates into one server Tick, so the next Snapshot has
no transform) is still moving; with the hold the copy jumped back to the old pose by up to 0.4 m
in `rooms.e2e.ts`. An Owner that stops sends velocity 0 first, so a later start still begins where
it really began.

---

## 11. Engine (UI-17, NET-20)

### 11.1 Options

```ts
export interface MultiplayerOptions {
  /** "auto" (default for browser Games): start once the Game server answered the session restore; "off": never. Headless Games default to "off". */
  readonly mode?: "auto" | "off";
  /** "quick" (default): `#join=CODE` in the URL fragment joins that Room, else QuickJoin of the current Level; "manual": the Game calls game.room.*. */
  readonly join?: "quick" | "manual";
  readonly encoding?: RealtimeEncoding;
  readonly playerPrefab?: string;
  readonly replicate?: readonly string[]; // added to DEFAULT_REPLICATED
  readonly remoteStrip?: readonly string[];
  readonly spawnRemote?: (world: World, spawn: RemoteSpawn) => EntityId;
  /** Replace default connection Screens by name, or false for none. */
  readonly screens?: Partial<Record<ConnectionScreenKind, string>> | false;
  readonly interpolationDelayMs?: number;
  readonly extrapolationLimitMs?: number;
}
export type ConnectionScreenKind =
  | "connecting"
  | "reconnecting"
  | "roomFull"
  | "versionMismatch"
  | "kicked";
```

- `defineProject({ multiplayer })` and `createGame({ multiplayer })`; the Game option wins key by
  key. `HeadlessGameOptions.net` gains `webSocket?: WebSocketFactory`.
- `applyCorrection` is the engine's physics `teleport` when the physics Plugin is present, else a
  transform write. `findPlayerCharacter` = the first Entity with `playerInput` and `transform`.
  `currentLevel` = `world.resource("level").current ?? ""`.

### 11.2 `game.room`

```ts
export interface GameRoom {
  /** "offline": no realtime (mode off, no server, or headless without one). */
  readonly status: RealtimeStatus | "offline";
  readonly info: RoomInfo | null;
  readonly playerId: number | null;
  readonly realtime: RealtimeClient | null;
  list(level?: string): Promise<readonly RoomInfo[]>;
  create(options?: { readonly level?: string; readonly isPrivate?: boolean }): Promise<RoomInfo>;
  join(target: { readonly joinCode: string } | { readonly roomId: string }): Promise<RoomInfo>;
  quickJoin(level?: string): Promise<RoomInfo>; // default: the current Level
  leave(): Promise<void>;
  onChange(listener: (room: GameRoom) => void): () => void;
}
```

`GameBase.room: GameRoom`. The methods reject with TAE8111 while `status` is `"offline"`.

### 11.3 Start-up and rejoin

1. The net glue restores the Session (M06). If the server answered (an Account is signed in or the
   restore reached the server), and `mode` is `auto`, the engine creates the realtime client
   (`accessToken` = the Session's current token, refreshed first when it expires within 60 s),
   installs the replication Plugin and connects. No server (TAE8001 under Vite alone) → `offline`,
   one information log.
2. `join: "quick"`: after Welcome and once the first Level is loaded, join `#join=CODE` from the
   fragment if present, else QuickJoin the current Level. Room full → the `roomFull` Screen.
3. A Welcome with `resumed: false` after a drop rejoins the same Room by id (fallback: QuickJoin).

Implementation note (C1): stream D: a failed first `connect()` leaves the client reconnecting;
to go "offline" the engine calls `close()`. The "Retry now" button can call `connect()`.

### 11.4 Connection Screens (UI-17)

Default Screens registered by the engine, named `engine.net.<kind>`, `modal: true`, no Tick hold,
text from the engine String Tables (`engine.net.*` keys in en and de):

| Kind              | Shown                                              | Content and buttons                                                   |
| ----------------- | -------------------------------------------------- | --------------------------------------------------------------------- |
| `connecting`      | `connecting` for more than 750 ms (TUNED) at start | "Connecting…"                                                         |
| `reconnecting`    | `reconnecting`                                     | "Connection lost. Reconnecting (attempt N) in S s…"; button Retry now |
| `roomFull`        | an auto-join was refused with `full`               | "This Room is full."; buttons Try again, New Room                     |
| `versionMismatch` | TAE8102                                            | "This Game was updated. Reload to continue."; button Reload           |
| `kicked`          | TAE8106                                            | reason text (`kicked`/`replaced`); button Reconnect                   |

Screens close themselves when the condition ends. A Game replaces one by name in
`multiplayer.screens` (the engine pushes the Game's Screen instead) or turns all off with `false`.
Reload calls `location.reload()`; Reconnect calls `connect()` and rejoins.

### 11.5 Diagnostics (NET-20)

- F3 overlay: rows `net` (status, encoding, Room Join Code, Players), `rtt` (RTT ± jitter ms),
  `bandwidth` (in/out kB/s), `loss` (simulated %); only when `game.room.realtime` exists. Row
  attributes `data-toyart-overlay-net`, `-rtt`, `-bandwidth`, `-loss`.
- F2 Dev Tools: a "Network" panel (`data-toyart-dev-panel="network"`) with number inputs for
  latency, jitter and loss (`data-toyart-net-sim="latencyMs|jitterMs|lossPercent"`), a JSON debug
  toggle (`data-toyart-net-json`), a Drop connection button and a table of bytes/s and messages/s
  per message type and direction. Development and automation builds only (the panel module is not
  in production bundles: `check:bundle` unchanged).

### 11.6 Automation (`__toyart.room`, dev/automation builds)

```ts
interface RoomAutomation {
  state(): {
    status: string;
    encoding: string;
    roomId: string | null;
    joinCode: string | null;
    playerId: number | null;
    players: number;
    rttMs: number;
    snapshots: number;
  };
  entities(): readonly ReplicatedEntityInfo[];
  simulate(settings: Partial<NetworkSimulationSettings>): void;
  setEncoding(encoding: RealtimeEncoding): Promise<void>;
  dropConnection(): void;
  stats(): { inBytesPerSecond: number; outBytesPerSecond: number; byType: readonly NetTypeStats[] };
}
```

`__toyart.state().room` carries `state()`.

Implementation note (D): `multiplayer.screens` maps a kind to a
`ScreenDefinition<ConnectionScreenProps>` (the Game's Screen itself), not to a name: the ui has no
registry of Screens by name, so the engine could not push a Screen it only knows by name. `false`
turns all off as specified. `ConnectionScreenProps` is `{ kind, room: { status, info, attempt,
nextAttemptInMs }, reason, actions: { retryNow, tryAgain, newRoom, reload, reconnect } }`.
`@toyart/engine` exports it with `ConnectionScreenKind`, `ConnectionScreenActions`,
`ConnectionScreenRoom`, `MultiplayerOptions`, `GameRoom`, `RoomAutomation`, `RoomAutomationState`,
the realtime and replication types (`RealtimeClient`, `RealtimeStatus`, `RealtimeEncoding`,
`RoomInfo`, `JoinedRoom`, `WelcomeInfo`, `ClockSync`, `NetStats`, `NetTypeStats`,
`NetworkSimulation`, `NetworkSimulationSettings`, `WebSocketFactory`, `WebSocketLike`,
`RemoteSpawn`, `ReplicatedEntityInfo`, `ReplicationView`) and `NetEntity`, `NetRemote`, `NetTime`,
`replicationOf`, `DEFAULT_REPLICATED`, `DEFAULT_REMOTE_STRIP`. `docs/multiplayer.md` (stream E)
still shows the name form and should show a ScreenDefinition.

Implementation note (D): Plugins are fixed once the Simulation exists, so `createGame` creates the
realtime client (idle) and appends the replication Plugin "net" (after the Game's Plugins, so their
replicated Components are registered) whenever `multiplayer.mode` resolves to "auto" and the Game
has a net client: every browser Game with a page origin, and headless Games with `account.enabled`
and `multiplayer.mode: "auto"` (`net.webSocket`, else the global WebSocket). The net Systems stay
no-ops until a Room is joined (invariant 8), so offline Games (every vite-preview e2e) behave as
before. `game.room.status` is "idle" until §11.3 decides, "offline" afterwards without a server.

Implementation note (D): `currentLevel` (and the default Level of create and quick join) is the
Level key `levelKeyOf(level.currentId ?? level.current)`: an Asset ID unchanged, a code Level name
in kebab case (`platformerCourse` becomes `platformer-course`), characters outside the server's
pattern dropped. `level.current` alone is a name such as `platformerCourse`, which the server
refuses (`^[a-z0-9][a-z0-9._/-]{0,127}$`, TAE8909 `invalidLevel`). The engine README's sentence
"`currentLevel` = `world.resource("level").current`" (stream E) should say this.

Implementation note (D): `applyCorrection` is `teleport(world, entity, position, { rotation,
keepVelocity: true })`, so the velocity a Correction sets (§10.6) survives the smoothing steps.

Implementation note (D): §11.3 in detail (`game_room.ts`). `begin()` runs right after `start()`
resolved (the first Level is loaded and compiled) and does not delay it. It awaits the restore's
outcome, which `NetGlue.restoreOutcome()` now reports: "answered" (204, an Account, or a problem
answer), "unavailable" (TAE8001) or "skipped" (`account.restore: false`). "unavailable": offline
with one information line. "answered" without a session: the engine first asks `GET /healthz`
(Accept JSON or HTML), because "no session" (204) is also what `vite preview` answers to any POST:
an HTML page or no answer (TAE8001) means offline, JSON or a problem means a Game server; then it
signs in a guest (`guest()`, persistent) so the Hello has a token. "skipped" waits for the Game's
own sign-in. A sign-in as
another Account closes the connection and connects again for the new one (the Welcome then
rejoins the Room); a sign-out closes it. A first `connect()` that fails with TAE8101 while the
client keeps reconnecting and never got a Welcome (a server without `/ws`) is closed and the room
goes "offline" with one information line.

Implementation note (review): only a first failure whose socket never opened (TAE8101 with
`details.stage: "open"`) makes the room "offline". A refusal after open (`serverFull`,
`helloTimeout`, ...) or a handshake timeout after open keeps the room "reconnecting" with backoff
(§7.3, §7.5), so a full or slow server at page load does not turn multiplayer off. Once offline,
`game.room.realtime` is null (the closed client stays private), as §11.2 says. The quick join: `#join=CODE` refused with `notFound`
falls back to a quick join of the current Level; `full` shows `roomFull`; other refusals log a
warning. The rejoin target is the last joined Room; it is forgotten on `leave()` and on `RoomLeft`
with reason `left` or `roomClosed`, and kept on `kicked`, `replaced` and `graceExpired`, so
"Reconnect" after TAE8106 rejoins too.

Implementation note (D): the Access Token. `@toyart/net` keeps the token inside its session and
exposes no accessor, so `createGameNetClient` passes the net client a `fetch` wrapper
(`realtime_token.ts`) that reads `accessToken` and `expiresIn` of every `/api/auth/*` session
answer and the bearer token of every authorized request (memory only). A token expiring within
60 s is refreshed by one `GET /api/account` (the HTTP client's proactive refresh). A
`NetAuth.accessToken()` in `@toyart/net` (stream C1) would replace the wrapper.

Implementation note (D): §11.4 details (`connection_screens.ts`). The Screens are `defineScreen`s
named `engine.net.<kind>` (see the §2 note on `SCREEN_NAME`), modal, context "menu",
`holdTicks: false`, `dismissible: false`, buttons with `data-toy-action` (`retryNow`, `tryAgain`,
`newRoom`, `reload`, `reconnect`). `reconnecting` shows only after the client had a Welcome (a
failing first connection goes offline instead); `roomFull` only while connected. Changes are
applied in a microtask (never inside a Tick phase). Headless Games show none. String keys:
`engine.net.connecting.title`, `engine.net.reconnecting.{title,body,retryNow}` (the body
"Reconnecting (attempt {attempt}) in {seconds} s…" is live), `engine.net.roomFull.{title,
tryAgain,newRoom}`, `engine.net.versionMismatch.{title,reload}`, `engine.net.kicked.{title,kicked,
replaced,reconnect}` and the panel's `engine.net.panel.*`; `engine.dev.netJson` (the M05
placeholder row of the dev tools panel) is gone.

Implementation note (D): §11.5 details. Overlay labels and values: `Net` "connected · msgpack ·
AB2C · 2 Players" ("no Room" outside one), `RTT` "34 ± 3 ms" ("–" before the first Pong),
`Bandwidth` "1.2 in / 0.8 out kB/s", `Loss` "2.0 %". The Network panel is mounted below the dev
tools panel in the same F2 host; besides the specified attributes it has `data-toyart-net-status`,
`data-toyart-net-drop` (the Drop connection button) and `data-toyart-net-traffic` (the table).
`check:bundle` forbids the module name `network_panel` and the marker `data-toyart-dev-panel`.
The eager chunks grew about 23 kB (gzip) with the realtime client, the protocol codec and
replication; they stay 4 kB under the M05 builds.

Implementation note (D): `__toyart.room.state().rttMs` is 0 before the first Pong (JSON has no
NaN); `encoding` is "msgpack" while offline. `simulate`, `setEncoding` and `dropConnection` throw
(or reject with) TAE8111 while the room is offline. `AutomationState.room` is always present
(status "offline" without realtime).

---

## 12. Tab-scoped guests and `deno task dev --clients N` (DEV-22)

- Server: `POST /api/auth/guest` accepts `{ "displayName"?, "persistent"?: boolean }`; `persistent:
  false` creates the guest Account and returns an Access Token **without** a Refresh Token or cookie
  (the Session cannot be refreshed; realtime resumes with Resume Tokens).
- `NetAuth.guest(options?: { displayName?: string; persistent?: boolean })`.
- Engine: in development and automation builds, the URL fragment parameter `tab-guest`
  (`#tab-guest` or `#tab-guest&join=CODE`) skips the cookie restore and signs in with
  `guest({ persistent: false })`, so every tab is its own guest. Ignored in production builds.
- `deno task dev [--clients N]` runs `tools/dev/dev.ts`: starts the DevHost as before (stdio
  inherited; Ctrl+C stops it), and with `--clients N` (1..8; otherwise TAE9708 and exit 1) waits for
  `http://localhost:5080/readyz` (timeout 180 s) and opens N browser tabs
  `http://localhost:5080/#tab-guest` 750 ms apart with the platform opener (`cmd /c start ""`,
  `open`, `xdg-open`). All tabs quick join the start Level, so they share one Room. Testable parts
  (argument parsing, URLs, opener command) are pure functions with a test.

Implementation note (C1): `NetAuth.guest(options?: GuestOptions)`; the body carries
`"persistent": false` only for a tab-scoped guest (the default body stays `{}` or
`{ displayName }`). The session of such a sign-in is not `refreshable`: no refresh timer, and
`refresh()` (the HTTP client's proactive refresh and 401 retry) resolves false without a
request, because the refresh cookie may belong to another tab's Account. `restore()` still uses
the cookie when called explicitly. A later persistent sign-in or a sign-out makes the session
refreshable again. `Session` gained `refreshable` and `signIn(body, { refreshable })`.

Implementation note (C1): `packages/net/src/testing/fake_routes.ts` (M06 fake HTTP server, no
M09 owner) ignores `persistent: false` and still issues a refresh cookie; a test that needs the
server side of §12 must use the C# tests (stream B).

Implementation note (D): `deno task dev` is `deno run --allow-run --allow-net=localhost
--allow-env tools/dev/dev.ts`. Arguments after `--` go to the DevHost; `--clients=N` is accepted
too; any other argument is TAE9708 as well (`toolchainErrors.invalidClientCount`, see the
integration note in §16.6). Ctrl+C: SIGINT and SIGBREAK (Windows) or SIGTERM (elsewhere) stop the
DevHost's process tree (`taskkill /T` on Windows); the task exits with the DevHost's code.

Implementation note (D): `#tab-guest` is read once in `createGame` (`location.hash`, honored in
dev and automation builds only) and becomes the default of `NetGlue.beginRestore()`; it also works
with `account.restore: false`.

Implementation note (review): `--clients N` opens `http://localhost:5080/?level=platformerCourse#tab-guest`
instead of `/#tab-guest`. The sandbox's start Level (`hello`) has no Player Character, so tabs on it
would share a Room with nothing moving; the platformer course is the Level `rooms.e2e.ts` covers
(`CLIENTS_LEVEL` in `tools/dev/dev.ts`).

---

## 13. Errors

TS realtime (`realtimeErrors`, `packages/net/src/realtime/realtime_errors.ts`), in `docs/errors.md`:

| Code    | Title                                    | Raised when                                                        |
| ------- | ---------------------------------------- | ------------------------------------------------------------------ |
| TAE8101 | Realtime connection failed               | the socket cannot open or no Welcome arrives                       |
| TAE8102 | Protocol version mismatch                | `Refused{ versionMismatch }`                                       |
| TAE8103 | Realtime handshake refused               | `Refused{ unauthorized }` without a resume to retry                |
| TAE8104 | Room request failed                      | `RoomRefused` or a request timeout (`details.reason`)              |
| TAE8105 | Resume window missed                     | Welcome `resumed: false` after a drop while in a Room              |
| TAE8106 | Disconnected by the server               | `Disconnect{ kicked                                                |
| TAE8107 | Invalid protocol message                 | decode or validation failure (either direction in TS)              |
| TAE8108 | Unknown replicated Component             | a `replicate` name is not registered                               |
| TAE8109 | Component cannot be replicated           | blob over `maxComponentBytes` or not encodable                     |
| TAE8110 | No way to show a remote Player Character | no Prefab, no local Player Character to clone and no `spawnRemote` |
| TAE8111 | Not connected                            | a Room request or send without a connection                        |

Codegen: **TAE8201** Breaking protocol change without a version bump (printed by
`protocol/codegen.ts`; listed under net/protocol in `docs/errors.md`).

C# server (`ServerErrors.Realtime.cs`, `ToyArtErrorCodes`):

| Code    | Title                           |
| ------- | ------------------------------- |
| TAE8901 | WebSocket origin refused        |
| TAE8902 | Protocol version mismatch       |
| TAE8903 | Realtime handshake failed       |
| TAE8904 | Message too large               |
| TAE8905 | Message rejected                |
| TAE8906 | Update for a non-owned Entity   |
| TAE8907 | Owned update corrected          |
| TAE8908 | Room full                       |
| TAE8909 | Room not found or invalid Level |
| TAE8910 | Room limit reached              |
| TAE8911 | Not available in single-player  |
| TAE8912 | Component blob rejected         |
| TAE8913 | Message rate limit exceeded     |
| TAE8914 | Slow consumer disconnected      |
| TAE8915 | JSON debug mode disabled        |
| TAE8916 | Player replaced                 |

Tooling: **TAE9708** Invalid `--clients` value (next free TAE97xx; the stream uses the next free
number if 9708 is taken and records it here).

Implementation note (A): the engine's error catalog list (`packages/engine/src/catalog/error_catalogs.ts`,
stream D) and `packages/engine/src/errors_catalog_test.ts` should register
`realtimeErrorTemplates` (TAE81xx, `packages/net/src/realtime/realtime_errors.ts`) and
`codegenErrorTemplates` (TAE8201, `protocol/codegen/codegen_errors.ts`); `docs/errors.md`
(stream E) needs their entries.

Implementation note (B): `ErrorCodeDocsTests.EveryCodeHasAHeadingAndAnAnchor` fails until
`docs/errors.md` (stream E) has a `## TAE89nn <title>` heading and `<a id="tae89nn"></a>` anchor for
TAE8901–TAE8916, titles as in §13 (`WebSocket origin refused`, `Protocol version mismatch`,
`Realtime handshake failed`, `Message too large`, `Message rejected`, `Update for a non-owned
Entity`, `Owned update corrected`, `Room full`, `Room not found or invalid Level`, `Room limit
reached`, `Not available in single-player`, `Component blob rejected`, `Message rate limit
exceeded`, `Slow consumer disconnected`, `JSON debug mode disabled`, `Player replaced`). Every
other server test passes.

Implementation note (B): the root `deno.json` `server:smoke` description (stream D owns the file)
should mention the realtime Room step; its permissions already suffice.

Implementation note (B): `docs/errors.md` should give the HTTP status B assigned to each TAE89xx
(`ServerErrors.StatusCodeOf`, required by `EveryServerCodeAnswersAStatus`): 8901 403, 8902 400,
8903 400, 8904 413, 8905 400, 8906 403, 8907 422, 8908 409, 8909 404, 8910 503, 8911 409, 8912 413,
8913 429, 8914 503, 8915 403, 8916 409. Only 8901 and 8903 are real HTTP answers (before the
upgrade); the others are codes of protocol messages and log lines.

Implementation note (C1): `docs/errors.md` (stream E) should list `connectionLost` among the
TAE8104 `details.reason` values, and the realtime client's close codes 4000–4002.

Implementation note (E): `docs/errors.md` now has headings for TAE8101-TAE8111 and TAE8201 (TS,
titles copied from `realtime_errors.ts` and `codegen_errors.ts`), TAE8901-TAE8916 (C#, titles
from contract §13) and TAE9708. The TAE8xxx range row stays as it was (its text "80xx-84xx TS
client" already covers 81xx and 82xx).

Implementation note (E): `packages/engine/src/errors_catalog_test.ts` (stream D) fails on this
stream's commit alone until the other streams land: it must register `realtimeErrorTemplates`
(net catalog, TAE81xx) and `codegenErrorTemplates` (TAE8201, outside the engine catalog, like
`TOOL_CATALOGS`; its prefix `^TAE82\d\d$`), stream D must add TAE9708 to a TAE97xx tool catalog
with the exact title ``Invalid `--clients` value`` (the heading text after the code), and stream
B must add the TAE89xx constants to `ToyArtErrorCodes.cs` (the test reads `= "TAE89nn";`) with the
titles of contract §13 (`ErrorCodeDocsTests.cs` compares them with the headings).

Implementation note (E): the server entries name `ServerErrors.Realtime.cs` (the file contract
§13 fixes) as "Source" instead of a factory name, because stream B chooses the factory names. If
B's names exist when integrating, the lines may switch to the `Factory:` form of TAE85xx-88xx.

Implementation note (E): TAE8905 also lists "an `OwnedUpdate` for another connection's Player
id" (contract §9.8 step 1 calls the whole message malformed, §4.3).

---

## 14. Logging and metrics

- Log category `ToyArtEngine.Realtime` (connections, handshake, limits) and `ToyArtEngine.Rooms`
  (Rooms, validation). Codes in the structured `code` property as in M06.
- Meter `ToyArtEngine` instruments (in `ToyArtMetrics`): `toyart.realtime.connections`
  (UpDownCounter), `toyart.realtime.messages` (Counter, tags `direction`, `type`),
  `toyart.realtime.bytes` (Counter, tags `direction`, `type`), `toyart.realtime.rejected` (Counter,
  tag `reason`: `tooLarge`, `malformed`, `notOwner`, `rateLimited`, `componentTooLarge`;
  review: also `tooManyComponents`, §9.6),
  `toyart.realtime.corrections` (Counter, tag `reason`), `toyart.rooms.open` (UpDownCounter),
  `toyart.room.tick.duration` (Histogram, ms), `toyart.room.tick.late` (Counter).

Implementation note (B): log categories `ToyArtEngine.Realtime` and `ToyArtEngine.Rooms` are in
`ToyArtLogCategories.All` under the keys `realtime` and `rooms` (the TS logger has no such
categories yet; the C#-to-TS naming rule still holds).

---

## 15. Tests and CI

### 15.1 Exit criteria → tests

| Exit criterion                                                                                                    | Test                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| QA-06: every message encodes in TS and decodes in C# and back, with generated fixtures                            | `protocol_fixtures_test.ts` + `ProtocolFixtureTests.cs` (§3.4); `codegen:check` keeps fixtures current                                                                                                                                                                                                                                                                                                                                             |
| `--clients 2`: two tabs, separate guests, one Room; each sees the other move without jitter at 20 Hz              | `rooms.e2e.ts` (DevHost): two browser contexts open `/#tab-guest`; both report the same `roomId`, different `playerId`; page A walks right 2 s (held key); page B samples A's remote copy every Frame: x never decreases by more than 1 mm, and no Tick step exceeds 3× the median step after the first 300 ms (TUNED). `tools/dev/dev_test.ts` covers the task                                                                                    |
| With 150 ms RTT and 2 % loss the own character responds on the next frame                                         | `rooms.e2e.ts`: `simulate({ latencyMs: 75, lossPercent: 2 })` on A; key down; A's own Player Character's x changes within 2 animation frames                                                                                                                                                                                                                                                                                                       |
| Non-owned updates dropped and logged; teleport corrected; oversized and too-deep rejected; foreign Origin refused | xUnit `Realtime/OwnershipValidationTests` (two clients; B sends A's net id → A's state unchanged, log TAE8906 captured, counter), `SanityCheckTests` (20 m jump in one update → Correction `teleport` with the old position; speed case), `DecodeLimitTests` (65 537-byte message → close 1009, TAE8904; depth 13 → close 1008, TAE8905; no Room command), `OriginTests` (403 TAE8901; same origin and listed origin accepted; no Origin accepted) |
| Closing a socket triggers reconnect with backoff and resumes within the 60 s grace window                         | `reconnect_test.ts` (fake timers + fake Room server: delays 1, 2, 4… s, resume keeps the Player, full Snapshot applied); xUnit `ResumeTests` (resume keeps Player id and Entity; after grace the Entity despawns); `rooms.e2e.ts` `dropConnection()` → same `playerId` and Room within 5 s                                                                                                                                                         |
| A protocol version mismatch shows the version screen with a reload button                                         | `rooms.e2e.ts`: `page.routeWebSocket("**/ws")` answers Hello with an encoded `Refused{ versionMismatch }`; `[data-toy-screen="engine.net.versionMismatch"]` visible with a Reload button; xUnit `HandshakeTests` (Hello with version 999 → Refused TAE8902)                                                                                                                                                                                        |
| A Game-defined Component with no C# type replicates as an opaque blob (≤ 4 KB)                                    | `rooms.e2e.ts`: the sandbox Component `toyBadge` (§16.1 D) set on A's Player Character appears on B's copy; xUnit `ComponentBlobTests` (4096 bytes forwarded byte-identical; 4097 rejected, TAE8912)                                                                                                                                                                                                                                               |
| A headless `@toyart/net` client in `deno test` joins a Room and receives Snapshots                                | `packages/net/src/realtime/headless_client_test.ts` (fake WebSocket + in-memory fake Room server: connect, quick join, ≥ 3 Snapshots); `rooms.e2e.ts` also runs two headless `createRealtimeClient`s against the DevHost (Deno `WebSocket`)                                                                                                                                                                                                        |

Screen roots carry `data-toy-screen="<name>"` (M05, `screen_root.ts`).

### 15.2 Other tests

- A: `msgpack_writer_test.ts`, `msgpack_reader_test.ts` (every form, limits, depth, skip),
  `value_codec_test.ts`, `codegen_test.ts` (DSL validation errors, lock: breaking change at the same
  version → TAE8201, append allowed, version bump rewrites, lower version fails), `quantize_test.ts`
  - C# `QuantizationTests.cs` on the shared vectors, `ProtocolValidation` tests.
- B (xUnit): `RoomManagerTests` (create/list/join/quick join, private, limits, concurrent quick
  joins, empty timeout, single-player mode), `RoomTickTests` (deterministic `Tick()`, Snapshots:
  full on join, deltas, despawns, table entries, Owners excluded), `SnapshotBackpressureTests`,
  `RateLimitTests`, `TickLoopTests` (fake `TimeProvider`: absolute deadlines, late reset),
  `RealtimeOptionsTests`, `GuestNonPersistentTests`, `JsonDebugTests` (allowed in Development,
  refused otherwise). Endpoint policy test: `/ws` is `AllowAnonymous`.
- C1: `transport_test.ts`, `handshake_test.ts`, `clock_sync_test.ts`, `reconnect_test.ts`,
  `network_simulation_test.ts` (order kept, loss → +200 ms, seeded), `rooms_test.ts`,
  `net_stats_test.ts`, `headless_client_test.ts`, `guest_persistent_test.ts`.
- C2: `replication_plugin_test.ts` (headless World + fake client: local registration, owned update
  contents, teleport hint, blob change detection, remote spawn/strip/capsule, Level filtering,
  re-materialize after despawn), `interpolation_test.ts`, `correction_test.ts`,
  `component_blob_test.ts`, `offline_noop_test.ts` (no Room → Systems allocate nothing).
- D: `game_room_test.ts` (headless Game with the fake client: auto join, rejoin after
  `resumed: false`, offline), `connection_screens_test.ts` (status → Screen model), overlay rows
  test, `tools/dev/dev_test.ts`, engine strings scan updated.

Implementation note (C2): the PERF-05 gate `packages/net/src/replication/offline_noop_test.ts`
("step(1) with the net Plugin and no Room allocates nothing") only measures under
`--expose-gc`; the root `deno.json` `test:alloc` file list (not owned by C2) should add it.
Under plain `deno test` it is ignored; the functional half of the file always runs.

Implementation note (C2): §15.2 lists `replication_plugin_test.ts` for both sides; the Remote
Copy cases live in `remote_copies_test.ts` (file size). Test support files:
`testing_fake_client.ts` (fake `RealtimeClient`) and `testing_world.ts` (a Simulation with the
assets and world Plugins over an in-memory manifest, the real physics Component definitions
registered without the physics Plugin, and stand-ins `playerInput` / `toyBadge`).

### 15.3 E2E and CI

- `apps/sandbox/e2e/rooms.e2e.ts` (self-served: DevHost in Development with the sandbox, like
  `server.e2e.ts`) with helpers in `apps/sandbox/e2e/rooms_page.ts`. One DevHost for the file.
- CI: new shard `rooms` (`only: rooms`, sets up .NET like `server`); `rest.skip` adds `rooms`;
  `e2e_shards_test.ts` updated. Every job ≤ 10 minutes.
- `tools/server/aot_smoke.ts` (QA-11) also opens `/ws` against the AOT binary: guest token over
  HTTP, Hello, Welcome, QuickJoin, one Snapshot (proves source-generated MessagePack under AOT).
- `template_smoke.ts`: the template Game auto-joins a Room after the first Frame (`__toyart.state()
  .room.status === "connected"` and a Room id within 10 s), with no console errors.

Implementation note (D): `rooms.e2e.ts` opens
`/?level=platformerCourse&quality=low&renderer=webgl2#tab-guest` (the course has a Player
Character; its Room key is `platformer-course`) at 320 × 180. Before the walk B teleports to
x = 18 and A to x = −5 (Console Command `teleport`), so A's 2 s walk (ArrowRight held) neither
crosses B's capsule nor reaches the first gap, and A waits 1.5 s after it sees B's copy (a first
copy compiles shaders under SwiftShader). The smoothness rules are judged while A walks: up to A's
key release plus the 100 ms interpolation delay (the stop itself, extrapolated from the last moving
state, may overshoot by a few mm). A Tick step counts the Ticks the sampling page dropped too
(`time.droppedTicks`): an overloaded page runs fewer Ticks than its clock while the copy follows
the server clock. The version mismatch uses `context.routeWebSocket`; the headless clients quick
join `level.headless-e2e`. Locally (Windows) the file takes about 20 s after the DevHost build.

Implementation note (review): the two tabs of step 1 are two pages of **one** browser context
(shared cookies, as `deno task dev --clients` opens them), not two contexts, so different
`playerId`s prove that `#tab-guest` skips the cookie restore. After step 4 the test drives the F2
Network panel on A (`rooms_network_panel.ts`): the three simulator inputs set
`simulation.settings`, the JSON toggle switches to "json" and back, the traffic table has rows and
Drop connection reconnects. That test found the inputs losing typed values: the panel re-renders
on every traffic change and wrote the stored setting back over a half-typed number before
`change`. Each input now applies every valid number on `input` and keeps its typed text while
focused (`SimulationInput` in `network_panel.tsx`). The `#tab-guest` glue and its production gate
(`effectiveNetFragment` in `realtime_glue.ts`) have unit tests in `net_glue_test.ts`.

---

## 16. Streams, ADRs, doc updates, terms, risks

### 16.1 Streams and file ownership

Stage 1 runs **A** alone (everything else uses its generated types). Stage 2 runs **B**, **C1**,
**C2**, **D** and **E** in parallel on disjoint files (§2).

| Stream | Owns                                                                                                                                                                                                                                                                                                                                                       |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A      | `protocol/**`, `packages/net/src/wire/**`, `packages/net/src/generated/**` (+ fixture test), `packages/net/src/replication/quantize*.ts`, `schemas/fixtures/protocol/**`, `schemas/fixtures/net-quantization.json`, `server/src/ToyArtEngine.Protocol/**`, `server/tests/…/Protocol/**` + `ProtocolRoundTripTests.cs`, `deno.json` codegen tasks if needed |
| B      | `server/src/ToyArtEngine.Server/**` (Realtime, Rooms, options, hosting, auth guest, metrics, errors), `server/tests/…/Realtime/**` and other server tests it changes, `server/hosts/**`, `tools/server/**`                                                                                                                                                 |
| C1     | `packages/net/mod.ts`, `packages/net/src/realtime/**`, `packages/net/src/auth.ts`, `session.ts`, `net_types.ts`, `packages/net/src/testing/fake_realtime_*.ts`, `packages/net/README.md`                                                                                                                                                                   |
| C2     | `packages/net/src/replication/**` (except quantize), exported through `packages/net/src/replication/exports.ts` which C1's `mod.ts` re-exports (`export * from "./src/replication/exports.ts"`; C1 creates the file empty)                                                                                                                                 |
| D      | `packages/engine/**`, `packages/ui/strings/**`, `tools/dev/**`, root `deno.json` (`dev` task only), `apps/sandbox/**`, `apps/demo/**`, `templates/content/toyart-game/client/**`, `tools/template/**`, `.github/workflows/ci.yml`                                                                                                                          |
| E      | `docs/**` except the ADRs and this contract, `CONTEXT.md`, root `README.md`, `AGENTS.md`, package READMEs other than net, `server/src/ToyArtEngine.Server/README.md`                                                                                                                                                                                       |

D adds to the sandbox a replicated Game Component `toyBadge { label: string (max 16), hue: number
0..360 }` on the Player Character (shown above it as a small colored marker or label is optional),
settable through the sandbox's console or automation, and `multiplayer: { replicate: ["toyBadge"]
}`; the demo sets `multiplayer.playerPrefab: "prefab.windup-player"` and strips its
`fallRespawn` from remote copies.

Implementation note (D): `toyBadge` is `{ label: string (max 16), hue: number 0..360 (deg) }`,
`visual: true` (outside the State Hash, so the Input Recordings stay valid), in the new Plugin
`sandboxMultiplayer` of `sandboxPlugins`; set it with `toyart.set(id, "toyBadge", …)`. No marker
is drawn. The sandbox also strips its `respawn` from Remote Copies. The demo strips `fallRespawn`
and `styleAnchor` (only the local Player Character drives the Style Zones); `playerInput`, the
Character Controller and `atSpawnPoint` are stripped by default. The template's client declares
`multiplayer: { mode: "auto", join: "quick", replicate: [], remoteStrip: [] }` with a comment.

### 16.2 New ADRs

0068 typed MessagePack codec and protocol lock; 0069 realtime connections, handshake and resume;
0070 Rooms tick on one thread and send deltas without acks; 0071 replication: quantized
transforms, opaque Components and remote copies.

### 16.3 Doc updates

`docs/features.md` statuses for the 28 features (and DEV-08 network rows); `docs/architecture/
overview.md` (Realtime and Rooms modules solid, replication data flow, `/ws` in the dev topology);
`docs/errors.md` (TAE81xx, TAE8201, TAE89xx, TAE9708); `CONTEXT.md` (§16.4); package READMEs (net,
engine, server); `docs/multiplayer.md` (new guide: Rooms, `multiplayer` options, replicated
Components, `netRemote`, testing with `--clients`, the diagnostics panel); template `README.md` and
`AGENTS.md`; `docs/roadmap/m09-protocol-and-rooms.md`; `AGENTS.md` status and map; root
`README.md` Status.

Implementation note (E): per the stream E task, E did not edit the root `AGENTS.md`, the root
`README.md`, `docs/roadmap/m09-protocol-and-rooms.md`, `packages/net/README.md` or
`server/src/ToyArtEngine.Server/README.md` (§16.3 lists them; other owners update them). E wrote
the docs against the contract while the code was written in parallel; the integrator should
re-read `docs/multiplayer.md`, the `game.room` section of `packages/engine/README.md` and the
template's `README.md`/`AGENTS.md` against the merged code.

Implementation note (E): `docs/features.md` keeps no status column (status lives on the roadmap
page); following M04-M08, E appended short "M09 ..." notes to the descriptions of the M09
features where the shipped scope differs from or narrows the description (NET-01, NET-03, NET-04,
NET-05, NET-06, NET-08, NET-10, NET-12, NET-15, NET-18, NET-20, NET-21, NET-30, QA-06, SEC-03,
SEC-13, SRV-04, SRV-05, SRV-17, SRV-27, SRV-29, SRV-34, DEV-22) and rewrote DEV-08's "network
stats come with their features" into the M09 network rows. NET-13, NET-14, SRV-06, SEC-07 and
UI-17 ship as described and got no note.

Implementation note (E): ADR 0010's status reads "Accepted (TS codec superseded by 0068)" in the
ADR index and in the ADR file's Status line only (the rest of the accepted ADR is unchanged).

Implementation note (E): `docs/architecture/overview.md` makes the Realtime and Rooms links
solid (Realtime also links to Auth, which validates Access Tokens, and Rooms to Protocol), adds
an M09 replication sequence above the target one, and adds `/ws` and `--clients` to the dev
topology. The section text "Solid boxes exist since M06" became "Solid links", which is what the
diagram actually distinguishes.

Implementation note (E): `docs/multiplayer.md` documents testing a generated Game with tabs at
`http://localhost:5000/#tab-guest` (contract §12 makes `#tab-guest` engine behaviour in every
dev build; `--clients` stays engine-only per §17). Its `toyBadge` example uses the field builders
(`field.string({ maxLength: 16 })`, `field.number({ min: 0, max: 360 })`) as §16.1 describes the
sandbox Component; stream D's actual definition may differ in detail.

### 16.4 New terms (`CONTEXT.md`)

- **Join Code**: the short code (4 characters) that names an open Room for joining. _Avoid_: room
  password, lobby code.
- **Resume Token**: the single-use secret a client sends to take its Player back after a dropped
  connection, within the grace window. _Avoid_: session token, reconnect key.
- **Owned Update**: an Owner's state of the Entities it simulates, sent at the server's tick rate.
  _Avoid_: input packet, client snapshot.
- **Correction**: the server's answer to an owned update that failed a sanity check, carrying the
  last accepted state. _Avoid_: rollback, reconciliation (that is the client's handling).
- **Remote Copy**: the Entity a client shows for a replicated Entity it does not own (`netRemote`).
  _Avoid_: ghost, proxy, puppet.
- **Net Id**: the per-Room integer that names a replicated Entity on the wire. _Avoid_: network
  entity id, Stable ID (that is the document identity).
- **Realtime Connection**: the WebSocket between a client and the Game server. _Avoid_: socket
  (for the concept), session (that is a sign-in).

Implementation note (E): `CONTEXT.md` adds the seven §16.4 terms in "Multiplayer and authority"
and updates two existing entries: the Access Token is now also sent in the realtime `Hello`, and
Session's _Avoid_ points at the new term Realtime Connection instead of "a transport, M09".

### 16.5 Risks carried into implementation

- MessagePack-CSharp v3 source generation of nested `[MessagePackObject]` classes, nullable struct
  fields and enums under Native AOT: `server:smoke` and the AOT CI job prove it; fallback: a
  generated hand-rolled formatter per type (Implementation note).
- Windows timer resolution (15.6 ms) for `Task.Delay` at 50 ms periods: deadlines are absolute and
  Snapshots carry `serverTimeMs`, so interpolation stays smooth; the jitter e2e runs on Linux CI.
- Prediction correction smoothing through physics teleports must not fight the platformer feel:
  Corrections only occur on failed checks; covered by `correction_test.ts`.
- `deno task dev` now runs through Deno: Ctrl+C must stop the DevHost and Vite (child process
  tree); covered manually and by stopping the child on `SIGINT`/`SIGBREAK`.
- e2e time: `rooms.e2e.ts` with a DevHost start and two contexts must stay inside one 10-minute
  shard.

### 16.6 Integration notes

What the integration of stage 2 changed or decided, after merging streams B, C1, C2 and E onto
stream A's commit. The streams touched disjoint files and merged without conflicts.

Implementation note (integration): stream D is not part of this integration. The engine surface of
§11 (`game.room`, the `multiplayer` options, connection Screens, the diagnostics rows and panel,
`__toyart.room`), `tools/dev/dev.ts` (`deno task dev --clients N`), the sandbox, demo and template
client configuration, the M09 e2e and the CI shard are not built yet. `docs/multiplayer.md`, the
`game.room` section of `packages/engine/README.md` and the template's `README.md` and `AGENTS.md`
(stream E) describe that surface from this contract, ahead of the code.

Implementation note (integration): the error catalogs. `packages/engine/src/catalog/error_catalogs.ts`
lists `realtimeErrorTemplates` as a second catalog of the package `net`, so the engine catalog
(`schemas/engine-catalog.json`, regenerated) lists TAE81xx with `package: "net"`.
`errors_catalog_test.ts` checks the net catalogs as two ranges (`^TAE80\d\d$` and `^TAE81\d\d$`)
and adds `codegenErrorTemplates` as the tool catalog `protocol/codegen` (`^TAE82\d\d$`). TAE9708 is
defined now as `toolchainErrors.invalidClientCount` in `tools/toolchain/toolchain_errors.ts` (and
its byte copy in the template's `client/tools/`), with the §13 title, so the catalogs and
`docs/errors.md` stay in step; `tools/dev/dev.ts` raises it when it exists.

Implementation note (integration): the requests of the notes above are done: the layering test
allows `net: ["core", "world"]` and `netInfo.dependsOn` lists `@toyart/world` (C2); `test:alloc`
runs `packages/net/src/replication/offline_noop_test.ts` (C2); the `server:smoke` description names
the Room step (B); `docs/errors.md` names the `ServerErrors` factory of each TAE89xx instead of the
file, and TAE8104 and `docs/multiplayer.md` list `details.reason: "connectionLost"` (C1). The HTTP
statuses of `ServerErrors.StatusCodeOf` are not copied into `docs/errors.md`: only TAE8901 and
TAE8903 are real HTTP answers, and each entry's Level line says how the code really surfaces.

Implementation note (integration): one `RealtimeClient` interface. C2's `FakeRealtimeClient`
(`replication/testing_fake_client.ts`) and C1's `createRealtimeClient` both type-check against
`RealtimeClient`; the TS2416 C2 met with a generic class method did not occur in C1's client. The
assumptions C2 recorded (dispatch of Welcome, RoomJoined, RoomLeft, Snapshot and Correction to
`on()` after the client applied them; `room` set on RoomJoined; the name table filled from
RoomJoined and every Snapshot) hold in C1's client and are now covered end to end by
`replication/replication_over_fake_server_test.ts`: two headless Games with the `net` Plugin over
real clients of C1's fake Room server see each other's Player Character, transform and `toyBadge`.
`testing_world.ts` gained `createReplicationTestGameWith(client)` for it. The fake client stays (it
is the unit-level driver that sets status and Room directly, not a second fake server); the
`playerInput` and `toyBadge` stand-ins stay because `@toyart/net` tests cannot import the engine.

Implementation note (integration): `nextAttemptInMs` is milliseconds, as its name says (C1); the
"Seconds" in the §7.1 comment is a slip of this document.

Implementation note (integration): `deno task codegen` found the generated protocol up to date
after the merge; only `schemas/engine-catalog.json` changed (the TAE81xx entries).

What the integration check after stream D changed or decided. Every exit criterion has the test
§15.1 names, and every test passes (TS checks, `test:alloc`, `codegen:check`, `assets:check`,
build, `check:bundle`, `dotnet build`/`test`/`format`, the `rooms` and `server` e2e shards).

Implementation note (integration): the Tick render time. `rooms.e2e.ts` failed about one run in
five: B's copy of A went back 5 mm, or a single Tick step was more than 3× the median. Two causes,
both in `net.clock`/`net.interpolate` (§10.7), and a unit test reproduces each
(`replication/tick_render_time_test.ts`). (1) Tick `i` of a Frame was shown at the Frame's clock
reading plus `i` Ticks, so after a Frame of several Ticks the copy stood up to a whole Frame ahead
and moved back on the next Frame. Now Tick `i` ends where the fixed-step accumulator puts it: the
Ticks run cover the owed time (the previous Frame's leftover `alpha × fixedDelta` plus this
Frame's real time; after `step(n)`, alpha 1, nothing is left over), the last Tick that runs ends at
the Frame's time minus the new leftover, and Ticks beyond `maxCatchUpTicks` are dropped before the
ones that run (`firstTickOffsetMs` in `replication/tick_render_time.ts`). `ReplicationOptions`
gains `maxCatchUpTicks` (default 5, the core default); the engine passes the Game's option. (2)
The Frame's clock reading (`Date.now()` plus the offset, read at a moment that varies inside a
loaded Frame, and moved forward at once by a Pong) jittered against the Frame's real time, by which
the Ticks are counted. Now the Frame's server time advances by `realDelta` and closes 10 % of the
gap to `clock.serverNow()` per Frame (TUNED `SERVER_CLOCK_FOLLOW`), never backwards; a gap over
250 ms (TUNED `SERVER_CLOCK_SNAP_MS`), the first Frame in a Room and `step(n)` take the estimate as
it is (`followServerClock`). `netTime.serverNowMs` and `renderTimeMs` carry that Frame time. With
both, a copy advances exactly one Tick of server time per Tick. The e2e's rules stay as D wrote
them; their judging moved into the pure module `apps/sandbox/e2e/rooms_jitter.ts` with a unit test
(`rooms_jitter_test.ts`). Twelve local runs of the `rooms` shard after the change passed.

Implementation note (integration): reviewed D's two changes outside its files. The §10.7 hold state
only after a copy that stood still (`snapshot_apply.ts`) stays: an Owner that stops sends velocity
0 first, so the C2 case it was made for still holds, and both cases have tests. The ui
`SCREEN_NAME` rule accepting `engine.<area>.<name>` stays; the ui `README.md` now says that the
`engine.` namespace names the engine's own Screens.

Implementation note (integration): docs brought in line with the code, as D's notes asked:
`docs/multiplayer.md` and the engine `README.md` describe `multiplayer.screens` as a
`ScreenDefinition<ConnectionScreenProps>` per kind (with the props) instead of a Screen name, and
the current Level as its Level key (an Asset ID as it is, a code Level name in kebab case).

Implementation note (integration): `game_room_test.ts` adds the §11.3 rule that had no test:
`#join=CODE` of a Room that is gone (`notFound`) falls back to a quick join of the current Level.

Implementation note (integration): left as they are. The access-token `fetch` wrapper
(`realtime_token.ts`) works; a `NetAuth.accessToken()` in `@toyart/net` would replace it and is
left to a later change. `game_room.ts` is 416 lines (start-up, rejoin and the request methods in
one class); a split is not needed for M09. `rooms.e2e.ts` has run only on Windows so far; the
first CI run of the `rooms` shard (Linux, SwiftShader) is the check of its TUNED thresholds.

---

## 17. Deferred to later milestones

- Ownership Transfer, owned spawns of new Entities by clients, delegated simulation, Owner-routed
  messages, Game Actions (M10: NET-09, NET-25, NET-26, NET-17).
- Server-chosen spawn points and Player persistence (NET-27 completion, M10/M13).
- Room Level flow (NET-28), Interest Management (NET-11, M13), bandwidth budgets (NET-19),
  presence and chat (NET-22), invite links beyond `#join=` (NET-29).
- Game protocol extensions (NET-24): Game message ids 10000+ are reserved now.
- `deno task dev --clients N` in generated Games (the template's `client/` task): engine repo only
  in M09.
- Saves of Room state (M10).
