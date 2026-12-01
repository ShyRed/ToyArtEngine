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

| Question                         | Decision                                                                                                                                                                              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codec                            | Generated, typed MessagePack writer/reader in TS (in-repo, `packages/net/src/wire/`); MessagePack-CSharp source-generated formatters + a generated envelope codec in C# (ADR 0068)     |
| Versioning                       | `protocolVersion` integer in `schema.ts` + `protocol/protocol.lock.json`; codegen fails on a breaking change at the same version (TAE8201); handshake compares versions only          |
| JSON debug mode                  | A second generated codec (named fields, enum names, base64 bytes) chosen per connection by subprotocol; server allows it in Development by default                                   |
| Transport                        | One WebSocket at `/ws`, one message per frame, `Hello` first (token never in the URL), Resume Tokens, origin allowlist (ADR 0069)                                                    |
| Reconnect                        | 1, 2, 4, 8, 16 s then every 30 s; resume within the 60 s grace window; full Snapshot after resume                                                                                    |
| Loss simulation                  | Delay, not drop: a "lost" message arrives 200 ms late and holds back later ones (TCP behaviour)                                                                                       |
| Rooms                            | Create / list / join by Room id or Join Code / quick join; one Room = one Level; seats counted in Players; empty Rooms close after 60 s                                                 |
| Single-player                    | `ToyArt:Realtime:Mode = SinglePlayer`: create and quick join make a private one-Player Room; listing and joining by code are refused; same client code                                |
| Server threading                 | One tick loop task per Room with an inbox; Room state single-threaded; absolute deadlines (ADR 0070)                                                                                  |
| Snapshots                        | Per connection delta against the last enqueued state; full on join/resume; skipped (not dropped) under backpressure; no acks                                                         |
| Positions                        | Chunk Key + Chunk-local mm (int32), `y` absolute mm; rotation smallest-three 3×10 bits in a uint32; velocity mm/s (ADR 0071)                                                         |
| Components                       | `transform` typed; everything else in `multiplayer.replicate` (default `characterState`) is an opaque blob ≤ 4 KB keyed by a per-Room name table                                     |
| Player spawn                     | Server creates the Player Character record on join (net id, Owner, no position); the Owner's first owned update places it                                                            |
| Remote copies                    | `spawnRemote` hook; default: the reported Prefab, else a clone of the local Player Character, with local-only Components stripped and the controller replaced by a kinematic capsule |
| Validation                       | Non-owned updates dropped and logged (TAE8906); speed and teleport checks send a Correction with the last accepted state (TAE8907)                                                   |
| Prediction                       | Owner simulates at once (no input replay: the server does not simulate); Corrections snap beyond 2 m, otherwise spread over 100 ms through the physics teleport                       |
| Interpolation                    | Remote copies at estimated server time − 100 ms; extrapolation by velocity up to 250 ms, then hold                                                                                    |
| Engine surface                   | `game.room` (status, Room, join methods, the realtime client); `multiplayer` options in `defineProject` and `createGame`; auto-join when a Game server answered                      |
| Connection UI                    | Five default, replaceable Screens: connecting, reconnecting, Room full, version mismatch (reload), kicked                                                                             |
| Dev tooling                      | F3 overlay net rows; F2 "Network" panel (simulation, JSON toggle, bytes/s per type); `deno task dev --clients N` with tab-scoped guests                                               |
| Headless                         | `createRealtimeClient` runs in Deno (global `WebSocket`); unit tests use an in-memory fake Room server; e2e runs headless clients against the DevHost                                |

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

| Path                                                       | Owner (§16.1) | Content                                                                         |
| ---------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------- |
| `protocol/dsl.ts`                                          | A             | DSL types and builders (§3.1)                                                   |
| `protocol/schema.ts`                                       | A             | `protocolVersion`, enums, structs, messages (§5)                                |
| `protocol/codegen.ts`, `protocol/codegen/*.ts`             | A             | Entry point; `ts_codegen.ts`, `cs_codegen.ts`, `fixtures.ts`, `lock.ts`         |
| `protocol/protocol.lock.json`                              | A (generated) | Shipped layout at `protocolVersion` (§3.3)                                      |
| `schemas/fixtures/protocol/messages.json`                  | A (generated) | QA-06 fixtures (§3.4)                                                           |
| `schemas/fixtures/net-quantization.json`                   | A             | Quantization vectors (§6), hand-written                                         |
| `packages/net/src/wire/*.ts`                               | A             | `MessagePackWriter`, `MessagePackReader`, `WireLimits`, value codec (§4)        |
| `packages/net/src/generated/protocol.g.ts`                 | A (generated) | Types, ids, codecs, validators (§3.2)                                           |
| `packages/net/src/replication/quantize.ts`                 | A             | §6 (TS)                                                                         |
| `server/src/ToyArtEngine.Protocol/Generated/Protocol.g.cs` | A (generated) | Types, ids, envelope codec, JSON codec, validators                              |
| `server/src/ToyArtEngine.Protocol/Quantization.cs`         | A             | §6 (C#)                                                                         |
| `packages/net/src/realtime/*.ts`                           | C1            | Realtime client (§7, §8 client side)                                            |
| `packages/net/src/auth.ts`, `session.ts`                   | C1            | `guest({ persistent: false })` (§12)                                            |
| `packages/net/src/testing/fake_realtime_*.ts`              | C1            | In-memory fake Room server and fake WebSocket (§15)                             |
| `packages/net/mod.ts`                                      | C1            | Exports; re-exports `src/replication/exports.ts`                                |
| `packages/net/src/replication/*.ts` (except quantize)      | C2            | §10                                                                             |
| `server/src/ToyArtEngine.Server/Realtime/`                 | B             | Endpoint, origin policy, connections, handshake, resume registry (§9.1–§9.3)    |
| `server/src/ToyArtEngine.Server/Rooms/`                    | B             | Room manager, Room, tick loop, Entity store, Snapshots, sanity checks (§8, §9)  |
| `server/src/ToyArtEngine.Server/Configuration/*`           | B             | `ToyArtOptions.Realtime` (§9.4) and validation                                  |
| `server/src/ToyArtEngine.Server/Auth/*`                    | B             | Non-persistent guests (§12)                                                     |
| `server/tests/ToyArtEngine.Server.Tests/Realtime/`         | B             | Integration tests (§15)                                                         |
| `tools/server/aot_smoke.ts`                                | B             | AOT smoke also joins a Room over `/ws`                                          |
| `packages/engine/src/net/realtime_*.ts`, `game_room.ts`    | D             | §11                                                                             |
| `packages/engine/src/net/connection_screens.ts`            | D             | UI-17                                                                           |
| `packages/engine/src/dev/*`                                | D             | Overlay rows, Network panel                                                     |
| `packages/ui/strings/*.strings.json`                       | D             | `engine.net.*` keys                                                             |
| `tools/dev/dev.ts`, root `deno.json` `dev` task            | D             | DEV-22                                                                          |
| `apps/sandbox`, `apps/demo`, template client               | D             | `multiplayer` config, replicated sample Component, e2e, CI shard                |
| `docs/**`, `CONTEXT.md`, package READMEs                   | E             | §16.3                                                                           |

`@toyart/net` imports `@toyart/core` and `@toyart/world` (replication spawns Prefabs) and nothing
else; it never imports physics, render, ui or engine. The engine wires physics (Correction
smoothing), ui (Screens) and the Player Character lookup through the options of §10.

---

## 3. Protocol DSL, codegen, versioning and fixtures (NET-02, NET-21, QA-06)

### 3.1 DSL (`protocol/dsl.ts`)

```ts
/** Scalar shorthands, accepted wherever a FieldType is (defaults of §3.1 limits apply). */
export type ScalarName =
  | "bool" | "int32" | "uint32" | "int64" | "float32" | "float64" | "string" | "bytes";

export type FieldType =
  | ScalarName
  | IntType | StringType | BytesType | ArrayType | OptionalType | EnumDef | StructDef;

export interface IntType {
  readonly kind: "int32" | "uint32" | "int64";
  readonly min?: number;
  readonly max?: number;
}
export interface StringType { readonly kind: "string"; readonly maxLength: number }
export interface BytesType { readonly kind: "bytes"; readonly maxBytes: number }
export interface ArrayType { readonly kind: "array"; readonly item: FieldType; readonly maxItems: number }
export interface OptionalType { readonly kind: "optional"; readonly value: FieldType }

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
  id: number, name: string, doc: string, direction: Direction, fields: FieldMap,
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

### 3.4 Fixtures (QA-06)

Codegen writes `schemas/fixtures/protocol/messages.json`:

```jsonc
{
  "protocolVersion": 1,
  "cases": [
    {
      "name": "Snapshot",            // "<Message>" or "<Message>.<variant>"
      "id": 15,
      "json": { "type": "Snapshot", "data": { /* … */ } },  // the JSON debug form
      "msgpack": "92 0f 98 …"        // lowercase hex, single spaces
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
  readonly maxBytes: number;  // whole message
  readonly maxDepth: number;  // nested arrays/maps, envelope included
}
export const CLIENT_DECODE_LIMITS: WireLimits; // { maxBytes: 4 * 1024 * 1024, maxDepth: 16 } TUNED

export class MessagePackReader {
  constructor(bytes: Uint8Array, limits: WireLimits);
  readonly offset: number;
  peekType(): "nil" | "bool" | "int" | "float" | "string" | "bytes" | "array" | "map";
  readNil(): void;
  readBool(): boolean;
  readInt(): number;      // any integer form; throws beyond ±2^53−1
  readNumber(): number;   // integer or float form
  readString(): string;
  readBytes(): Uint8Array; // copy
  readArrayHeader(): number; // counts depth
  readMapHeader(): number;
  endContainer(): void;      // pops depth
  skip(): void;              // skips one value (extra trailing fields)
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
export function quantizePosition(position: Readonly<Vec3>, chunkSizeMeters: number, out: NetTransform): NetTransform;
export function dequantizePosition(transform: Readonly<NetTransform>, chunkSizeMeters: number, out: Vec3): Vec3;
export function quantizeRotation(rotation: Readonly<Quat>): number;  // uint32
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
  readonly encoding?: RealtimeEncoding;       // default "msgpack"
  readonly webSocket?: WebSocketFactory;      // default globalThis.WebSocket
  readonly now?: () => number;                // monotonic ms; default performance.now
  readonly wallClock?: () => number;          // Unix ms for clientTimeMs; default Date.now
  readonly timers?: RealtimeTimers;           // default globalThis timers
  readonly engineVersion?: string;            // sent in Hello, logged by the server
  readonly reconnectDelaysMs?: readonly number[]; // default [1000, 2000, 4000, 8000, 16000]
  readonly maxReconnectDelayMs?: number;      // default 30000 (used after the list)
  readonly requestTimeoutMs?: number;         // default 10000 (room requests)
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
  readonly inBytesPerSecond: number;   // over the last 2 s window, TUNED
  readonly outBytesPerSecond: number;
  /** Percentage of messages the simulator marked lost over the last 10 s (0 without simulation). */
  readonly lossPercent: number;
  readonly snapshotsPerSecond: number;
  byType(): readonly NetTypeStats[];
}

export interface NetworkSimulationSettings {
  readonly latencyMs: number;  // added one way, each direction (RTT + 2×latency)
  readonly jitterMs: number;   // uniform 0..jitter extra, order kept
  readonly lossPercent: number; // 0..100: share of messages delayed by LOSS_RETRANSMIT_MS
}
export interface NetworkSimulation {
  readonly settings: NetworkSimulationSettings;
  readonly enabled: boolean;   // any setting non-zero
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
  createRoom(options: { readonly level: string; readonly isPrivate?: boolean }): Promise<JoinedRoom>;
  joinRoom(target: { readonly joinCode: string } | { readonly roomId: string }): Promise<JoinedRoom>;
  quickJoin(level: string): Promise<JoinedRoom>;
  leaveRoom(): Promise<void>;

  /** Queues a toServer message (TAE8111 when not connected; refuses toClient types). */
  send(message: ToServerMessage): void;
  on<T extends ProtocolMessageType>(
    type: T, handler: (data: Extract<ProtocolMessage, { type: T }>["data"]) => void,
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

### 7.3 Handshake (NET-05)

1. Open the socket with the subprotocol. 2. Send `Hello{ protocolVersion: PROTOCOL_VERSION,
schemaHash, engineVersion, accessToken: await accessToken() ?? "", resumeToken, clientTimeMs }`.
3. Wait for `Welcome` (timeout 10 s → TAE8101 and reconnect path) or `Refused`:

| `Refused.reason`    | Client                                                                                |
| ------------------- | ------------------------------------------------------------------------------------- |
| `versionMismatch`   | status `closed`, `lastError` TAE8102 (`details.serverProtocolVersion`); no reconnect  |
| `unauthorized`      | when a resume token was sent: drop it and retry once without; else `closed`, TAE8103  |
| `jsonDebugDisabled` | switch to msgpack and reconnect at once                                               |
| others              | reconnect path                                                                        |

`Welcome.resumed` true: the client keeps its Room (`Welcome.room`, `playerNetId`) and expects a
full Snapshot. A Welcome with `resumed: false` while the client was in a Room means the grace window
was missed: `room` becomes null, `lastError` TAE8105, and the engine rejoins (§11.3).

### 7.4 Heartbeat and clock (NET-14)

- `Ping` five times at connect 200 ms apart (TUNED), then every `Welcome.heartbeatMs` (default
  5000). Every Pong is a clock sample: `rtt = now − sentAt`, `offset = serverTimeMs − (wallAtSend
  + rtt / 2)`.
- No message for `Welcome.timeoutMs` (default 15 000) → the client closes (4001) and reconnects.
- `serverNow()` = `wallClock() + offsetMs`, monotonic: it never decreases between calls (a negative
  offset change is applied as a slew of at most 10 % of elapsed time, TUNED).

### 7.5 Reconnect and resume (NET-15)

- An unexpected close (not `close()`, not a final refusal) sets `reconnecting`; attempts follow
  `reconnectDelaysMs` then `maxReconnectDelayMs` forever, with `attempt` and `nextAttemptInMs`
  exposed. Each attempt sends `Hello` with the latest Resume Token.
- After `resumeGraceMs` since the drop the client still reconnects but expects `resumed: false`.
- Snapshot state is reset on every Welcome; a full Snapshot follows a resume.
- `Disconnect{ reason: "kicked" | "replaced" }`: status `closed`, `lastError` TAE8106, no reconnect.
  `Disconnect` with other reasons: reconnect path.

### 7.6 Network simulation (NET-20, development)

Outgoing and incoming messages pass a delay line: `due = max(previousDue, now + latency +
uniform(0, jitter) + (lost ? LOSS_RETRANSMIT_MS : 0))`, `lost` with probability `lossPercent/100`
from a `SeededRandom` (seed 0x7e7, so tests are repeatable). Order is always kept; nothing is
dropped. The simulator never delays the local simulation: Prediction (§10.6) makes the own Player
Character respond on the next Frame regardless.

---

## 8. Rooms and single-player (NET-06, SRV-06, SRV-29)

### 8.1 Behaviour

| Request      | Rooms mode                                                                                                       | SinglePlayer mode                                       |
| ------------ | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `ListRooms`  | open, non-private Rooms (optionally of one Level), most Players first, at most 256                              | `RoomList` empty (listing disabled); not an error       |
| `CreateRoom` | new Room (`MaxRooms`, TAE8910 `roomLimit`), the Player joins                                                     | new private Room with `maxPlayers` 1                    |
| `JoinRoom`   | by `roomId` or `joinCode` (TAE8909 `notFound`, TAE8908 `full`)                                                   | refused: `singlePlayer` (TAE8911)                       |
| `QuickJoin`  | the open non-private Room of that Level with the most Players and a free seat, else a new public Room           | like `CreateRoom`                                       |
| `LeaveRoom`  | Player removed now, its Entities despawned; `RoomLeft{ reason: "left" }`                                         | same                                                    |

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

### 9.4 Options (`ToyArt:Realtime`)

| Key                                  | Default            | Meaning                                                                     |
| ------------------------------------ | ------------------ | --------------------------------------------------------------------------- |
| `Mode`                               | `Rooms`            | `Rooms` or `SinglePlayer` (SRV-29)                                          |
| `MaxRooms`                           | `100`              | Open Rooms per process                                                      |
| `MaxConnections`                     | `1000`             | Open realtime connections                                                   |
| `EmptyRoomTimeout`                   | `00:01:00`         | Close a Room with no Players after this                                     |
| `ResumeGrace`                        | `00:01:00`         | Keep a dropped Player this long                                             |
| `HelloTimeout`                       | `00:00:05`         |                                                                             |
| `HeartbeatInterval`                  | `00:00:05`         | Sent to clients in Welcome                                                  |
| `Timeout`                            | `00:00:15`         | Silence before either side closes                                           |
| `MaxMessageBytes`                    | `65536`            | Largest client message                                                      |
| `MaxMessageDepth`                    | `12`               | Nesting limit                                                               |
| `MaxMessagesPerSecond`               | `120`              | Per connection (burst twice that)                                           |
| `MaxComponentBytes`                  | `4096`             | Largest opaque Component blob (SRV-34)                                      |
| `AllowedOrigins`                     | `[]`               | Extra browser origins for `/ws`                                             |
| `AllowJsonDebug`                     | null               | null: Development only                                                      |
| `SlowConsumerTimeout`                | `00:00:05`         | Skipped Snapshots for this long → disconnect                                |
| `Validation:MaxSpeed`                | `50`               | m/s, before tolerance (TUNED; falls and dashes stay under)                  |
| `Validation:SpeedTolerance`          | `1.25`             | factor                                                                      |
| `Validation:SpeedSlack`              | `0.5`              | m added per update                                                          |
| `Validation:TeleportDistance`        | `10`               | m in one update that counts as a teleport                                   |
| `Validation:ClientTeleports`         | `Allow`            | `Allow` (rate-limited) or `Deny`                                            |
| `Validation:TeleportCooldown`        | `00:00:01`         | Minimum time between flagged teleports                                      |
| `Validation:MaxAltitude`             | `2000000`          | m; `|y|` beyond → `outOfBounds`                                             |

The existing `MaxPlayersPerRoom`, `TickRateHz` and `ChunkSizeMeters` are used as documented since
M00. The validator adds every problem to TAE8503 (non-positive numbers and spans, unknown `Mode`,
`AllowedOrigins` entries that are not absolute `http(s)://host[:port]` origins).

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

---

## 10. Client replication (NET-08, NET-10, NET-12, NET-13)

### 10.1 Components and Resources (`@toyart/net`)

```ts
export const NetEntity: ComponentDefinition; // "netEntity": { netId: integer ≥ 1, owner: integer ≥ 0, prefab: string }
export const NetRemote: ComponentDefinition; // "netRemote": {} marker on copies this client does not own
// both: authored: false, persist: false
export const NetTime: ResourceDefinition;    // "netTime": { serverNowMs: number, renderTimeMs: number, connected: boolean }
```

Module augmentation adds `netEntity`, `netRemote` to `ComponentTypes` and `netTime` to
`ResourceTypes`.

### 10.2 Plugin

```ts
export interface RemoteSpawn {
  readonly netId: number;
  readonly ownerPlayerId: number;
  readonly prefab: string;           // "" when the Owner reported none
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
  readonly applyCorrection?: (world: World, entity: EntityId, position: Vec3, rotation: Quat) => void;
  readonly interpolationDelayMs?: number;   // default 100 (TUNED, two server Ticks at 20 Hz)
  readonly extrapolationLimitMs?: number;   // default 250
  readonly correctionSmoothingMs?: number;  // default 100
  readonly correctionSnapDistance?: number; // default 2 m
}

export const DEFAULT_REMOTE_STRIP: readonly string[]; // ["playerInput", "characterIntent", "characterController", "atSpawnPoint"]
export const DEFAULT_REPLICATED: readonly string[];   // ["characterState"]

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
  readonly entity: EntityId | null;    // null while not materialized (other Level)
  readonly level: string;
  readonly position: Vec3;
  readonly rotation: Quat;
}
```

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

### 10.4 Component blobs

`encodeComponentData(def, data, { purpose: "save", refOf: uid-or-null }, problems)` →
`encodeValue` → bytes. More than `welcome.maxComponentBytes` → the Component is skipped with a
warning TAE8109 (once per Component name per Entity). Receivers decode with `decodeComponentData`
(references resolved through `uid`; unknown references become `null`) and write the data with
`world.ensure`. Owners send a blob when its bytes differ from the last sent bytes.

### 10.5 Systems (plugin `net`)

| System            | Phase       | Order                                                       | Work                                                                                                                         |
| ----------------- | ----------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `net.clock`       | `input`     | first                                                       | `netTime.serverNowMs = clock.serverNow()`, `renderTimeMs = serverNow − interpolationDelayMs`, `connected`                     |
| `net.receive`     | `preTick`   | Label `netReceive`                                          | Applies queued Snapshots and Corrections (in arrival order); registers the local Player Character (`netEntity` with `playerNetId`) |
| `net.interpolate` | `preTick`   | after `net.receive`                                         | Writes remote copies' `transform` at `renderTimeMs` (+ `ctx.time` progress inside the Frame)                                 |
| `net.correct`     | `preTick`   | after `net.interpolate`                                     | Applies pending Correction smoothing steps through `applyCorrection`                                                         |
| `net.send`        | `postTick`  | Label `netSend`, after every other `postTick` System         | At most `tickRateHz` per second: one `OwnedUpdate` for every owned Entity (reused writer)                                     |

Received messages are queued by the client callbacks and consumed only by `net.receive`, so World
changes happen inside Ticks. All of them return at once when the client is not in a Room.

### 10.6 Prediction and reconciliation (NET-12)

- The Owner simulates its Entities with the normal Systems; nothing waits for the server.
- `net.send` sets `teleport: true` when the owned Entity moved more than
  `TeleportDistance`-equivalent `TELEPORT_HINT_DISTANCE_M = 5` (TUNED) since the last sent update.
- A Correction: error `e = corrected − current`. `|e| > correctionSnapDistance` → `applyCorrection`
  once with the corrected pose. Otherwise the error is applied in equal steps over
  `correctionSmoothingMs` worth of Ticks (6 at 60 Hz), each through `applyCorrection` with the
  current position plus the step. Velocity is set from the Correction when the Entity has
  `characterState`. A newer Correction replaces a pending one.

### 10.7 Interpolation (NET-13)

- Per remote Entity: a ring buffer of the last 32 states (server time, position, rotation,
  velocity). At `renderTimeMs` the two bracketing samples are interpolated (position lerp, rotation
  slerp). Past the newest sample: extrapolate with its velocity up to `extrapolationLimitMs`, then
  hold. Before the oldest: hold the oldest.
- The rendered motion is the Tick transform plus render's existing between-Tick interpolation; the
  e2e jitter check (§15.1) measures the Tick transforms.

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
  readonly replicate?: readonly string[];       // added to DEFAULT_REPLICATED
  readonly remoteStrip?: readonly string[];
  readonly spawnRemote?: (world: World, spawn: RemoteSpawn) => EntityId;
  /** Replace default connection Screens by name, or false for none. */
  readonly screens?: Partial<Record<ConnectionScreenKind, string>> | false;
  readonly interpolationDelayMs?: number;
  readonly extrapolationLimitMs?: number;
}
export type ConnectionScreenKind = "connecting" | "reconnecting" | "roomFull" | "versionMismatch" | "kicked";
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
  quickJoin(level?: string): Promise<RoomInfo>;  // default: the current Level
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

### 11.4 Connection Screens (UI-17)

Default Screens registered by the engine, named `engine.net.<kind>`, `modal: true`, no Tick hold,
text from the engine String Tables (`engine.net.*` keys in en and de):

| Kind              | Shown                                                            | Content and buttons                                                       |
| ----------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `connecting`      | `connecting` for more than 750 ms (TUNED) at start               | "Connecting…"                                                             |
| `reconnecting`    | `reconnecting`                                                   | "Connection lost. Reconnecting (attempt N) in S s…"; button Retry now     |
| `roomFull`        | an auto-join was refused with `full`                             | "This Room is full."; buttons Try again, New Room                         |
| `versionMismatch` | TAE8102                                                          | "This Game was updated. Reload to continue."; button Reload               |
| `kicked`          | TAE8106                                                          | reason text (`kicked`/`replaced`); button Reconnect                       |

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
  state(): { status: string; encoding: string; roomId: string | null; joinCode: string | null; playerId: number | null; players: number; rttMs: number; snapshots: number };
  entities(): readonly ReplicatedEntityInfo[];
  simulate(settings: Partial<NetworkSimulationSettings>): void;
  setEncoding(encoding: RealtimeEncoding): Promise<void>;
  dropConnection(): void;
  stats(): { inBytesPerSecond: number; outBytesPerSecond: number; byType: readonly NetTypeStats[] };
}
```

`__toyart.state().room` carries `state()`.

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

---

## 13. Errors

TS realtime (`realtimeErrors`, `packages/net/src/realtime/realtime_errors.ts`), in `docs/errors.md`:

| Code    | Title                                  | Raised when                                                                    |
| ------- | -------------------------------------- | ------------------------------------------------------------------------------ |
| TAE8101 | Realtime connection failed             | the socket cannot open or no Welcome arrives                                   |
| TAE8102 | Protocol version mismatch              | `Refused{ versionMismatch }`                                                   |
| TAE8103 | Realtime handshake refused             | `Refused{ unauthorized }` without a resume to retry                            |
| TAE8104 | Room request failed                    | `RoomRefused` or a request timeout (`details.reason`)                          |
| TAE8105 | Resume window missed                   | Welcome `resumed: false` after a drop while in a Room                          |
| TAE8106 | Disconnected by the server             | `Disconnect{ kicked | replaced }`                                              |
| TAE8107 | Invalid protocol message               | decode or validation failure (either direction in TS)                          |
| TAE8108 | Unknown replicated Component           | a `replicate` name is not registered                                           |
| TAE8109 | Component cannot be replicated         | blob over `maxComponentBytes` or not encodable                                 |
| TAE8110 | No way to show a remote Player Character | no Prefab, no local Player Character to clone and no `spawnRemote`           |
| TAE8111 | Not connected                          | a Room request or send without a connection                                    |

Codegen: **TAE8201** Breaking protocol change without a version bump (printed by
`protocol/codegen.ts`; listed under net/protocol in `docs/errors.md`).

C# server (`ServerErrors.Realtime.cs`, `ToyArtErrorCodes`):

| Code    | Title                            |
| ------- | -------------------------------- |
| TAE8901 | WebSocket origin refused         |
| TAE8902 | Protocol version mismatch        |
| TAE8903 | Realtime handshake failed        |
| TAE8904 | Message too large                |
| TAE8905 | Message rejected                 |
| TAE8906 | Update for a non-owned Entity    |
| TAE8907 | Owned update corrected           |
| TAE8908 | Room full                        |
| TAE8909 | Room not found or invalid Level  |
| TAE8910 | Room limit reached               |
| TAE8911 | Not available in single-player   |
| TAE8912 | Component blob rejected          |
| TAE8913 | Message rate limit exceeded      |
| TAE8914 | Slow consumer disconnected       |
| TAE8915 | JSON debug mode disabled         |
| TAE8916 | Player replaced                  |

Tooling: **TAE9708** Invalid `--clients` value (next free TAE97xx; the stream uses the next free
number if 9708 is taken and records it here).

---

## 14. Logging and metrics

- Log category `ToyArtEngine.Realtime` (connections, handshake, limits) and `ToyArtEngine.Rooms`
  (Rooms, validation). Codes in the structured `code` property as in M06.
- Meter `ToyArtEngine` instruments (in `ToyArtMetrics`): `toyart.realtime.connections`
  (UpDownCounter), `toyart.realtime.messages` (Counter, tags `direction`, `type`),
  `toyart.realtime.bytes` (Counter, tags `direction`, `type`), `toyart.realtime.rejected` (Counter,
  tag `reason`: `tooLarge`, `malformed`, `notOwner`, `rateLimited`, `componentTooLarge`),
  `toyart.realtime.corrections` (Counter, tag `reason`), `toyart.rooms.open` (UpDownCounter),
  `toyart.room.tick.duration` (Histogram, ms), `toyart.room.tick.late` (Counter).

---

## 15. Tests and CI

### 15.1 Exit criteria → tests

| Exit criterion                                                                                       | Test                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| QA-06: every message encodes in TS and decodes in C# and back, with generated fixtures              | `protocol_fixtures_test.ts` + `ProtocolFixtureTests.cs` (§3.4); `codegen:check` keeps fixtures current                                                                                                                                                                                                                                                     |
| `--clients 2`: two tabs, separate guests, one Room; each sees the other move without jitter at 20 Hz | `rooms.e2e.ts` (DevHost): two browser contexts open `/#tab-guest`; both report the same `roomId`, different `playerId`; page A walks right 2 s (held key); page B samples A's remote copy every Frame: x never decreases by more than 1 mm, and no Tick step exceeds 3× the median step after the first 300 ms (TUNED). `tools/dev/dev_test.ts` covers the task |
| With 150 ms RTT and 2 % loss the own character responds on the next frame                            | `rooms.e2e.ts`: `simulate({ latencyMs: 75, lossPercent: 2 })` on A; key down; A's own Player Character's x changes within 2 animation frames                                                                                                                                                                                                              |
| Non-owned updates dropped and logged; teleport corrected; oversized and too-deep rejected; foreign Origin refused | xUnit `Realtime/OwnershipValidationTests` (two clients; B sends A's net id → A's state unchanged, log TAE8906 captured, counter), `SanityCheckTests` (20 m jump in one update → Correction `teleport` with the old position; speed case), `DecodeLimitTests` (65 537-byte message → close 1009, TAE8904; depth 13 → close 1008, TAE8905; no Room command), `OriginTests` (403 TAE8901; same origin and listed origin accepted; no Origin accepted) |
| Closing a socket triggers reconnect with backoff and resumes within the 60 s grace window           | `reconnect_test.ts` (fake timers + fake Room server: delays 1, 2, 4… s, resume keeps the Player, full Snapshot applied); xUnit `ResumeTests` (resume keeps Player id and Entity; after grace the Entity despawns); `rooms.e2e.ts` `dropConnection()` → same `playerId` and Room within 5 s                                                                  |
| A protocol version mismatch shows the version screen with a reload button                           | `rooms.e2e.ts`: `page.routeWebSocket("**/ws")` answers Hello with an encoded `Refused{ versionMismatch }`; `[data-toy-screen="engine.net.versionMismatch"]` visible with a Reload button; xUnit `HandshakeTests` (Hello with version 999 → Refused TAE8902)                                                                                            |
| A Game-defined Component with no C# type replicates as an opaque blob (≤ 4 KB)                      | `rooms.e2e.ts`: the sandbox Component `toyBadge` (§16.1 D) set on A's Player Character appears on B's copy; xUnit `ComponentBlobTests` (4096 bytes forwarded byte-identical; 4097 rejected, TAE8912)                                                                                                                                                     |
| A headless `@toyart/net` client in `deno test` joins a Room and receives Snapshots                  | `packages/net/src/realtime/headless_client_test.ts` (fake WebSocket + in-memory fake Room server: connect, quick join, ≥ 3 Snapshots); `rooms.e2e.ts` also runs two headless `createRealtimeClient`s against the DevHost (Deno `WebSocket`)                                                                                                                 |

Screen roots carry `data-toy-screen="<name>"` (M05, `screen_root.ts`).

### 15.2 Other tests

- A: `msgpack_writer_test.ts`, `msgpack_reader_test.ts` (every form, limits, depth, skip),
  `value_codec_test.ts`, `codegen_test.ts` (DSL validation errors, lock: breaking change at the same
  version → TAE8201, append allowed, version bump rewrites, lower version fails), `quantize_test.ts`
  + C# `QuantizationTests.cs` on the shared vectors, `ProtocolValidation` tests.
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

### 15.3 E2E and CI

- `apps/sandbox/e2e/rooms.e2e.ts` (self-served: DevHost in Development with the sandbox, like
  `server.e2e.ts`) with helpers in `apps/sandbox/e2e/rooms_page.ts`. One DevHost for the file.
- CI: new shard `rooms` (`only: rooms`, sets up .NET like `server`); `rest.skip` adds `rooms`;
  `e2e_shards_test.ts` updated. Every job ≤ 10 minutes.
- `tools/server/aot_smoke.ts` (QA-11) also opens `/ws` against the AOT binary: guest token over
  HTTP, Hello, Welcome, QuickJoin, one Snapshot (proves source-generated MessagePack under AOT).
- `template_smoke.ts`: the template Game auto-joins a Room after the first Frame (`__toyart.state()
  .room.status === "connected"` and a Room id within 10 s), with no console errors.

---

## 16. Streams, ADRs, doc updates, terms, risks

### 16.1 Streams and file ownership

Stage 1 runs **A** alone (everything else uses its generated types). Stage 2 runs **B**, **C1**,
**C2**, **D** and **E** in parallel on disjoint files (§2).

| Stream | Owns                                                                                                                                                                                                                                                                                         |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A      | `protocol/**`, `packages/net/src/wire/**`, `packages/net/src/generated/**` (+ fixture test), `packages/net/src/replication/quantize*.ts`, `schemas/fixtures/protocol/**`, `schemas/fixtures/net-quantization.json`, `server/src/ToyArtEngine.Protocol/**`, `server/tests/…/Protocol/**` + `ProtocolRoundTripTests.cs`, `deno.json` codegen tasks if needed |
| B      | `server/src/ToyArtEngine.Server/**` (Realtime, Rooms, options, hosting, auth guest, metrics, errors), `server/tests/…/Realtime/**` and other server tests it changes, `server/hosts/**`, `tools/server/**`                                                                                     |
| C1     | `packages/net/mod.ts`, `packages/net/src/realtime/**`, `packages/net/src/auth.ts`, `session.ts`, `net_types.ts`, `packages/net/src/testing/fake_realtime_*.ts`, `packages/net/README.md`                                                                                                     |
| C2     | `packages/net/src/replication/**` (except quantize), exported through `packages/net/src/replication/exports.ts` which C1's `mod.ts` re-exports (`export * from "./src/replication/exports.ts"`; C1 creates the file empty)                                                                   |
| D      | `packages/engine/**`, `packages/ui/strings/**`, `tools/dev/**`, root `deno.json` (`dev` task only), `apps/sandbox/**`, `apps/demo/**`, `templates/content/toyart-game/client/**`, `tools/template/**`, `.github/workflows/ci.yml`                                                              |
| E      | `docs/**` except the ADRs and this contract, `CONTEXT.md`, root `README.md`, `AGENTS.md`, package READMEs other than net, `server/src/ToyArtEngine.Server/README.md`                                                                                                                          |

D adds to the sandbox a replicated Game Component `toyBadge { label: string (max 16), hue: number
0..360 }` on the Player Character (shown above it as a small colored marker or label is optional),
settable through the sandbox's console or automation, and `multiplayer: { replicate: ["toyBadge"]
}`; the demo sets `multiplayer.playerPrefab: "prefab.windup-player"` and strips its
`fallRespawn` from remote copies.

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
