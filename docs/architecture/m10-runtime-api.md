# M10 runtime API contract

- Status: accepted for implementation; **binding for M10** (milestone [M10 Authority, Game Actions and Saves](../roadmap/m10-authority-actions-saves.md)). Where it disagrees with the M01–M09 contracts, this document wins.
- Date: 2026-12-01
- Toolchain: unchanged from M09 (Deno 2.9.5, .NET SDK 11.0.100, MessagePack-CSharp 3.1.12). No new npm or NuGet package.

Several engineers implement M10 against this document **in parallel**. It fixes the engine protocol
additions, the Game protocol DSL and codegen, the C# Rule Handler API, ownership, delegated
simulation, Owner-routed messages, Interest Management, server spawns, persistence, Edit Layers,
graceful shutdown, the Room Level flow, invite links, the client and engine surfaces, error codes
and test locations. The M01–M09 contracts stay binding for everything this document does not
change. Terms follow [CONTEXT.md](../../CONTEXT.md); the terms M10 adds are listed in §17.4.

Approach in one paragraph: **the server learns the Level.** It reads the Room's Level document,
binds every `networked` Entity to a Net Id by Stable ID, and places each Player Character itself
(saved position, else a spawn point). Owners are Players or the server; delegated Entities (NPCs,
props) go to the lowest-RTT Player, transferable ones to whoever asks first. A Game declares its
own Game Actions, events, Entity messages, data tables and server-visible Components in its own
`protocol/schema.ts`; codegen writes TS and C#, and the traffic rides in engine envelopes as tagged
payloads (ADR 0072). Rule Handlers run on the Room thread and answer with results or coded,
localizable errors (ADR 0073). Rooms mark state dirty and a writer flushes it to SQLite every 10 s
and on shutdown; Edit Layers are sequenced per-Chunk op lists (ADR 0075). Each client receives only
Entities within two Chunks of its Player Character (ADR 0076).

How to read the signatures: same rules as M01–M09 (code blocks are the public contract; MUST and
"fails with TAEnnnn" are binding and tested; **TUNED** numbers live in one named constant).

## Contents

0. Decisions at a glance
1. Invariants
2. Packages and file layout
3. Engine protocol additions (`protocol/schema.ts`, version 2)
4. Game protocols: DSL, codegen, generated code (NET-24, AST-17)
5. Server: the Level on the server, spawns, networked Entities (NET-27, ADR 0074)
6. Ownership Transfer, delegated simulation, Owner-routed messages (NET-09, NET-25, NET-26)
7. Interest Management and the spatial index (NET-11, WLD-13)
8. Game Actions and Rule Handlers (NET-17, SRV-15, SEC-08)
9. Inventory (GPK-08)
10. Persistence, Edit Layers, Saves, graceful shutdown (SRV-12, PROC-27, WLD-06, SRV-25)
11. Room Level flow and invite links (NET-28, NET-29)
12. Client: `@toyart/net` additions
13. Engine: `game.room`, `game.actions`, tables, Screens, automation
14. Template and apps
15. Errors, logging, metrics
16. Tests and CI (QA-19)
17. Streams, ADRs, doc updates, terms, risks
18. Deferred

---

## 0. Decisions at a glance

| Question                | Decision                                                                                                                                                              |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Game protocol transport | Tagged payloads (tag ≥ 10000) inside engine envelopes `GameAction`, `GameActionResult`, `GameEvent`, `EntityMessage`, `EntityMessageDelivery` (ADR 0072)              |
| DSL and codegen         | New package `@toyart/protocol` (DSL + Game codegen), shipped to Games by `ToyArtEngine.Client`; Game C# uses explicit formatters (no source generator)                |
| Server knows the Level  | Reads Level and Prefab documents through the Project content; extracts spawn points and `networked` Entities; code Levels keep the M09 behaviour                      |
| Networked Entities      | Component `networked { simulation, transferable, persist }`; bound by Stable ID on both sides; clients hold them (kinematic) until bound                              |
| Spawns (NET-27)         | Saved position in this Game World, else spawn point (round robin), else unplaced (M09); sent in `RoomJoined.spawn` / `LevelStart.spawn`                               |
| Ownership Transfer      | Request/release messages; first valid request in a Tick wins; distance, held-by-other and cooldown checks; new Owner gets the last state; others see it next Snapshot |
| Delegated simulation    | Lowest reported RTT (Ping carries it); reassigned in the Tick after the delegate leaves or drops; dormant with no connected Player                                    |
| Entity messages         | Client → server → Owner, in Room order; optional C# handler may drop or consume; a message to an Entity the sender owns is delivered locally                          |
| Interest Management     | Chunk index; Chebyshev radius 2; distance ≥ 2 every 2nd Tick; Level-bound Entities unbind instead of despawning (ADR 0076)                                            |
| Rule Handlers           | `IGameActionHandler<TReq, TRes>` via DI; run on the Room thread with a Room synchronization context; 10 s timeout; `GameError(code, key, params)` (ADR 0073)          |
| Built-in actions        | `ChangeLevel`, `SaveNow`, `InventoryMove`, `InventoryDiscard` (engine tags 100–199); events `Saved`, `InventoryChanged`                                               |
| Persistence             | Game World = Level key in Rooms; tables `world_entities`, `edit_ops`, `player_saves`; write-behind flush every 10 s; reads on the connection task (ADR 0075)          |
| Shutdown                | SIGTERM: refuse Hellos, final Room snapshots, drain writer, `Disconnect{serverShutdown}`, close; ≤ 10 s                                                               |
| Level flow              | `LevelChange` → clients load → `LevelReady` → all ready or 30 s → `LevelStart{spawn}` per member                                                                      |
| Invite links            | `game.room.inviteLink()` → `<origin><path>#join=CODE`; the fragment is removed after joining                                                                          |

### 0.1 Checks the design rests on

- `MessagePackWriter`/`MessagePackReader` are public structs in the `MessagePack` assembly that
  `ToyArtEngine.Protocol` already references; generated Game C# can use them without the source
  generator (VERIFIED by the M09 CI fix: the engine codec calls formatters directly).
- C# `partial void` methods without an implementation compile away, so stream A can wire Room seams
  that later streams implement in their own files.
- Level and Prefab documents are canonical JSON (ADR 0042); the server already parses canonical
  documents (`Documents/CanonicalJson.cs`).

### 0.2 Considered and not adopted

Top-level Game messages, a source generator in Games (ADR 0072); handlers on the receive task
(ADR 0073); server-simulated NPCs, continuous RTT rebalancing (ADR 0074); synchronous writes, Chunk
snapshots (ADR 0075); Euclidean per-Entity interest (ADR 0076); Open World streaming, persistent
Player despawn on leave in Open Worlds, Edit Layer compaction, terrain and Kit Piece ops (M12/M13).

---

## 1. Invariants

1. M09 invariants 1–9 hold. Every byte on the wire, Game payloads included, is written and read by
   generated code.
2. Engine tags are 1–9999 and Game tags 10000–2147483647; codegen refuses anything else (TAE8202).
3. The server decodes the engine envelope (limits, SEC-03) before any Game codec or handler sees a
   payload; a payload is decoded with the same byte, depth and field limits.
4. A Room's state, its Entities, Edit Layers and Player inventories are changed only on its tick
   loop. Rule Handlers run there too (ADR 0073).
5. The Room thread never touches SQLite or the file system. Loads happen before a command reaches
   the Room; writes go through the persistence writer (ADR 0075).
6. Each Entity has exactly one Owner (a Player id or 0). Only the Owner's updates apply.
7. Offline (no Room), the net Systems still return at once and allocate nothing; `networked`
   Entities simulate like any other Entity; `test:alloc`, Input Recordings and every M01–M09 e2e run
   unchanged.
8. A code Level (no document the server can read) behaves exactly as in M09: no server spawns, no
   networked Entities, Owner-placed Player Characters.

---

## 2. Packages and file layout

| Path                                                                       | Stream     | Contents                                                                                                                                                                                                              |
| -------------------------------------------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/protocol/` (new `@toyart/protocol`)                              | A          | `mod.ts` (DSL), `codegen.ts` (Game codegen library), `game_codegen.ts` (CLI), `src/**`, `README.md`                                                                                                                   |
| `protocol/`                                                                | A          | `schema.ts` (v2), `dsl.ts` (re-exports `@toyart/protocol`), engine codegen, lock, fixtures                                                                                                                            |
| `packages/net/src/generated/`                                              | A          | regenerated `protocol.g.ts`                                                                                                                                                                                           |
| `packages/net/src/game/`                                                   | A, C1      | descriptors and payload codecs (A); actions, events, Entity messages client side (C1)                                                                                                                                 |
| `packages/net/src/replication/networked_component.ts`                      | A          | the `networked` Component                                                                                                                                                                                             |
| `packages/net/src/realtime/`, `packages/net/src/replication/`              | C1         | client protocol handling, multi-owner replication, edit ops, Level flow plumbing                                                                                                                                      |
| `packages/net/src/testing/`                                                | C1         | fake realtime server additions                                                                                                                                                                                        |
| `packages/world/src/spatial/`                                              | C1         | `SpatialIndex`, Resource `spatialIndex` (WLD-13)                                                                                                                                                                      |
| `packages/engine/src/net/`, `packages/engine/src/game/`                    | D1         | `game.room` additions, `game.actions`, tables, inventory view, Screens, automation                                                                                                                                    |
| `apps/sandbox/`, `.github/workflows/ci.yml`                                | D1         | Level `level.net-yard`, crate Prefab, `authority.e2e.ts`, shard `authority`                                                                                                                                           |
| `templates/content/toyart-game/`, `tools/template/`                        | D2         | Game schema, codegen task, generated code, handlers, box, roaming car, marbles via Game Actions                                                                                                                       |
| `server/src/ToyArtEngine.Protocol/Generated/`                              | A          | regenerated engine C#                                                                                                                                                                                                 |
| `server/src/ToyArtEngine.Server/Gameplay/` (public API)                    | A          | public types of §4.4, §8, §9 and registration methods; internal registries                                                                                                                                            |
| `server/src/ToyArtEngine.Server/Gameplay/Internal/`                        | B2         | action dispatch, synchronization context, tables, inventory, built-in actions                                                                                                                                         |
| `server/src/ToyArtEngine.Server/Rooms/` (authority files)                  | B1         | `Room.cs`, `Room.Ownership.cs`, `Room.Delegation.cs`, `Room.EntityMessages.cs`, `Room.Interest.cs`, `Room.LevelFlow.cs`, `Room.Spawns.cs`, `SnapshotBuilder.cs`, `ServerEntity.cs`, `RoomManager.cs`, `ChunkIndex.cs` |
| `server/src/ToyArtEngine.Server/Rooms/Room.GameActions.cs`                 | B2         | the Room side of §8                                                                                                                                                                                                   |
| `server/src/ToyArtEngine.Server/Rooms/Room.Persistence.cs`                 | B3         | dirty tracking, flush snapshots, Edit Layer application                                                                                                                                                               |
| `server/src/ToyArtEngine.Server/World/`, `Content/`                        | B1         | `LevelCatalog`, `LevelInfo`, `ProjectContentReader`                                                                                                                                                                   |
| `server/src/ToyArtEngine.Server/Persistence/`, `Storage/`                  | B3         | writer, repositories, migration `0002_persistence.sql`, shutdown                                                                                                                                                      |
| `server/src/ToyArtEngine.Server/Realtime/RealtimeConnection*.cs`           | A          | dispatch cases for every new message (post commands)                                                                                                                                                                  |
| `server/tests/ToyArtEngine.Server.Tests/{Authority,Gameplay,Persistence}/` | B1, B2, B3 | tests per stream                                                                                                                                                                                                      |
| `docs/`                                                                    | E          | guides, READMEs, CONTEXT, features (not `docs/errors.md`, which stream A writes)                                                                                                                                      |

Stream A also seeds every shared seam so B1, B2, B3, C1 and E work on disjoint files:
`RoomCommand.cs` (all new command records), `ServerEntity.cs` fields, the `partial void` hooks in
`Room.cs` (§5.5), `ToyArtOptions` additions and validation (§15.4), DI entry points
(`GameplayServices.Add`, `PersistenceServices.Add`, called from `AddToyArtEngine`), the internal
interfaces `ILevelCatalog`, `IWorldStore`, `IPlayerSaveStore` with no-op implementations, the TS
types of §12 (`realtime_types.ts`, `replication_types.ts`), and every error code of §15 with its
catalog entry and `docs/errors.md` text.

---

## 3. Engine protocol additions (`protocol/schema.ts`, version 2)

`protocolVersion` becomes **2** (many new messages; a v1 client gets `Refused{versionMismatch}`).
Existing messages and structs only gain appended fields.

```ts
// ---- Appended enum values -------------------------------------------------
// RefusalReason += "shuttingDown"
// RoomRefusalReason += "levelUnavailable"

// ---- New enums ------------------------------------------------------------
export const OwnershipReason = enumType("OwnershipReason", "Why an Entity's Owner changed or did not.", [
  "requested", "denied", "released", "delegated", "ownerLeft", "revoked", "levelChange", "idle",
]);
export const EditOpKind = enumType("EditOpKind", "One Edit Layer operation.", [
  "place", "remove", "modify", "terrain", "kitPiece",   // terrain, kitPiece: reserved (M12/M13)
]);
export const LevelChangeReason = enumType("LevelChangeReason", "Why the Room changes Level.", [
  "change", "restart", "roundEnd",
]);

// ---- Appended fields -----------------------------------------------------
// Ping:        rttMs: t.int32({ min: 0, max: 60000 })          // the client's current estimate, 0 = unknown
// EntitySpawn: stableId: t.string(128)                          // "" = not bound to a Level or Edit Layer Entity
// EntityUpdate: owner: t.optional(t.int32({ min: 0 }))          // set when the Owner changed
// RoomJoined:  spawn: t.optional(NetTransform), worldId: t.string(128), hostPlayerId: t.int32({ min: 0 }),
//              levelChangeId: "uint32"                           // 0 = no Level flow running

// ---- New structs ----------------------------------------------------------
export const EntityState = struct("EntityState", "The last accepted state handed to a new Owner.", {
  transform: NetTransform, velocity: NetVector, components: t.array(ComponentBlob, 64),
});
export const GameErrorParam = struct("GameErrorParam", "One named parameter of a Game error.", {
  name: t.string(32), value: t.string(256),
});
export const GameError = struct("GameError", "A failure: stable code, String Table key, parameters.", {
  code: t.string(16), key: t.string(128), params: t.array(GameErrorParam, 16),
});
export const EditOp = struct("EditOp", "One Edit Layer operation in a Chunk.", {
  chunkX: "int32", chunkZ: "int32", seq: t.uint32({ min: 1 }), kind: EditOpKind,
  stableId: t.string(128), prefab: t.string(128), transform: t.optional(NetTransform),
  components: t.array(ComponentBlob, 64),
});
export const InventorySlot = struct("InventorySlot", "One inventory slot (empty: itemId \"\").", {
  itemId: t.string(64), count: t.int32({ min: 0 }),
});

// ---- New messages ---------------------------------------------------------
message(19, "GameAction", "A Game Action request.", "toServer", {
  requestId: t.uint32({ min: 1 }), actionTag: t.int32({ min: 1 }), payload: t.bytes(16384),
}),
message(20, "GameActionResult", "The answer to a Game Action.", "toClient", {
  requestId: t.uint32({ min: 1 }), actionTag: t.int32({ min: 1 }), ok: "bool",
  payload: t.bytes(16384), error: t.optional(GameError),
}),
message(21, "GameEvent", "A server push of a Game event.", "toClient", {
  serverTick: "uint32", eventTag: t.int32({ min: 1 }), payload: t.bytes(16384),
}),
message(22, "EntityMessage", "A typed message to whoever owns an Entity.", "toServer", {
  netId: t.uint32({ min: 1 }), messageTag: t.int32({ min: 1 }), payload: t.bytes(4096),
}),
message(23, "EntityMessageDelivery", "An Entity message routed to its Owner.", "toClient", {
  serverTick: "uint32", fromPlayerId: t.int32({ min: 0 }), netId: t.uint32({ min: 1 }),
  messageTag: t.int32({ min: 1 }), payload: t.bytes(4096),
}),
message(24, "RequestOwnership", "Ask to own an Entity.", "toServer", {
  requestId: t.uint32({ min: 1 }), netId: t.uint32({ min: 1 }),
}),
message(25, "ReleaseOwnership", "Give an owned Entity back to its default authority.", "toServer", {
  requestId: t.uint32({ min: 1 }), netId: t.uint32({ min: 1 }),
}),
message(26, "OwnershipChanged", "An ownership answer or an assignment to this client.", "toClient", {
  requestId: "uint32",                       // 0 = server-initiated
  netId: t.uint32({ min: 1 }), ownerPlayerId: t.int32({ min: 0 }), granted: "bool",
  reason: OwnershipReason, code: t.string(16), state: t.optional(EntityState),
}),
message(27, "EditOps", "Edit Layer operations of the Room's Game World.", "toClient", {
  worldId: t.string(128), full: "bool", ops: t.array(EditOp, 4096),
}),
message(28, "LevelChange", "The Room changes Level; load it and answer LevelReady.", "toClient", {
  changeId: t.uint32({ min: 1 }), level: t.string(128), reason: LevelChangeReason,
  readyTimeoutMs: t.int32({ min: 0 }),
}),
message(29, "LevelReady", "This client loaded the Level of a Level change.", "toServer", {
  changeId: t.uint32({ min: 1 }), level: t.string(128),
}),
message(30, "LevelStart", "Play starts on the new Level; place the Player Character.", "toClient", {
  changeId: t.uint32({ min: 1 }), level: t.string(128), worldId: t.string(128),
  spawn: t.optional(NetTransform), serverTick: "uint32",
}),

// ---- Built-in Game Actions and events (engine tags 100–199, §8.6, §9) ------
gameAction(100, "ChangeLevel", "Change the Room's Level (host or Rule Handler).", {
  request: { level: t.string(128), reason: LevelChangeReason }, result: {},
}),
gameAction(101, "SaveNow", "Save this Player and the Game World now.", {
  request: {}, result: { savedAtMs: "int64" },
}),
gameAction(110, "InventoryMove", "Move, stack, split or swap inventory slots.", {
  request: { fromSlot: t.int32({ min: 0, max: 1023 }), toSlot: t.int32({ min: 0, max: 1023 }), count: t.int32({ min: 1 }) },
  result: {},
}),
gameAction(111, "InventoryDiscard", "Remove items from a slot.", {
  request: { slot: t.int32({ min: 0, max: 1023 }), count: t.int32({ min: 1 }) }, result: {},
}),
gameEvent(150, "Saved", "The Player's save and the Game World were written.", { savedAtMs: "int64" }),
gameEvent(151, "InventoryChanged", "The Player's whole inventory.", {
  revision: "uint32", slots: t.array(InventorySlot, 1024),
}),
```

- `requestId` of `GameAction`, `RequestOwnership` and `ReleaseOwnership` shares the client's Room
  request counter (M09 §5).
- Payload bytes of a Game Action, event or Entity message are the MessagePack array of the payload
  struct (same wire rules as messages). In JSON debug mode they travel as base64 like any `bytes`.
- Engine codegen writes descriptors for the built-in actions and events into `protocol.g.ts` and
  `Protocol.g.cs` (§4.3, §4.4) next to the message types.

---

## 4. Game protocols: DSL, codegen, generated code (NET-24, AST-17)

### 4.1 `@toyart/protocol` (DSL)

`protocol/dsl.ts` moves into `packages/protocol/` and is re-exported from `protocol/dsl.ts`, so
the engine schema keeps its imports. Additions:

```ts
export interface GameErrorDef {
  readonly code: string;
  readonly key: string;
} // code ≤ 16 chars, key ≤ 128
export interface GameActionDef {
  readonly kind: "gameAction";
  readonly tag: number;
  readonly name: string;
  readonly doc: string;
  readonly request: StructDef;
  readonly result: StructDef; // named `<Name>Request` / `<Name>Result`
  readonly errors: Readonly<Record<string, GameErrorDef>>; // camelCase names
}
export interface GameEventDef {
  readonly kind: "gameEvent";
  readonly tag: number;
  readonly name: string;
  readonly doc: string;
  readonly payload: StructDef;
}
export interface EntityMessageDef {
  readonly kind: "entityMessage";
  readonly tag: number;
  readonly name: string;
  readonly doc: string;
  readonly payload: StructDef;
}
export interface DataTableDef {
  readonly kind: "dataTable";
  readonly name: string;
  readonly doc: string; // camelCase table name
  readonly row: StructDef;
  readonly key: string; // a string field of row
  readonly assetId: string; // "table.<kebab-name>"
}
export interface ServerComponentDef {
  readonly kind: "serverComponent";
  readonly name: string;
  readonly doc: string; // the Component name
  readonly fields: FieldMap; // scalars, strings, optionals only
}

export function gameAction(tag: number, name: string, doc: string, spec: {
  readonly request: FieldMap;
  readonly result: FieldMap;
  readonly errors?: Readonly<Record<string, GameErrorDef>>;
}): GameActionDef;
export function gameEvent(tag: number, name: string, doc: string, fields: FieldMap): GameEventDef;
export function entityMessage(
  tag: number,
  name: string,
  doc: string,
  fields: FieldMap,
): EntityMessageDef;
export function dataTable(
  name: string,
  doc: string,
  row: StructDef,
  options: { readonly key: string; readonly assetId?: string },
): DataTableDef;
export function serverComponent(name: string, doc: string, fields: FieldMap): ServerComponentDef;
```

- A Game schema is a module whose exports include `protocolVersion` (integer ≥ 1) and any number of
  `struct`, `enumType`, `gameAction`, `gameEvent`, `entityMessage`, `dataTable` and
  `serverComponent` values. `message(...)` is refused in a Game schema (TAE8202).
- Tags: engine schema 1–9999, Game schema ≥ 10000; unique across all kinds in one schema; append
  only (the lock, §4.2).
- A `serverComponent` reads the blob a client sends for that Component (M09 §10.4: the save-purpose
  `encodeValue` form). Codegen supports the field kinds whose `encodeValue` form is fixed: `bool`,
  integers, floats, strings, `optional` of those. Unknown map keys are skipped.

### 4.2 Codegen

```ts
// packages/protocol/codegen.ts
export interface GameCodegenOptions {
  readonly schema: string; // path of the Game's protocol/schema.ts
  readonly tsOut: string; // folder; writes game_protocol.g.ts
  readonly csOut: string; // folder; writes GameProtocol.g.cs
  readonly csNamespace: string; // e.g. "ToyGame.Server.Generated"
  readonly lock: string; // path of the Game's protocol.lock.json
  readonly check?: boolean; // compare only; exit 1 on a difference (codegen:check)
}
export interface GameCodegenResult {
  readonly written: readonly string[];
  readonly unchanged: readonly string[];
}
export function generateGameProtocol(options: GameCodegenOptions): Promise<GameCodegenResult>;
```

- CLI: `deno run --allow-read --allow-write <engine>/protocol/game_codegen.ts --schema … --ts …
  --cs … --namespace … --lock … [--check]`. In a Game the engine path is
  `.toyart/engine/protocol/game_codegen.ts` (shipped by `ToyArtEngine.Client` like every engine
  package; `@toyart/protocol` joins the managed import map).
- The lock works as the engine's (ADR 0068, TAE8201): a breaking change at the same
  `protocolVersion` fails.
- `deno task codegen` in the engine repo also regenerates the template's Game protocol, and
  `codegen:check` checks it.

### 4.3 Generated TS (`client/src/generated/game_protocol.g.ts`)

For each item, codegen writes the TS types (M09 §3.1 mapping) and a descriptor from `@toyart/net`
(§12.1):

```ts
export const protocolVersion: number;
export const schemaHash: string;
export interface CollectMarbleRequest {
  stableId: string;
}
export interface CollectMarbleResult {
  itemId: string;
  count: number;
}
export const CollectMarble: GameActionDescriptor<CollectMarbleRequest, CollectMarbleResult>;
export const CollectMarbleErrors: {
  readonly notInReach: GameErrorDef;
  readonly gone: GameErrorDef;
};
export const MarbleCollected: GameEventDescriptor<MarbleCollectedEvent>;
export const Bump: EntityMessageDescriptor<BumpMessage>;
export interface ItemDef {
  id: string;
  nameKey: string;
  maxStack: number;
}
export const itemsTable: DataTableDescriptor<ItemDef>;
export const ItemDefCodec: PayloadCodec<ItemDef>; // one per exported struct
```

The engine's own built-in descriptors (`ChangeLevel`, `SaveNow`, `InventoryMove`,
`InventoryDiscard`, `Saved`, `InventoryChanged`) are exported from `@toyart/net` the same way.

### 4.4 Generated C# (`Server/Generated/GameProtocol.g.cs`) and its engine types

```csharp
namespace ToyArtEngine.Server.Gameplay;

public delegate T PayloadReader<T>(ref MessagePackReader reader);
public delegate void PayloadWriter<T>(ref MessagePackWriter writer, T value);
public delegate T JsonRowReader<T>(ref Utf8JsonReader reader);

public sealed class PayloadCodec<T>(PayloadReader<T> read, PayloadWriter<T> write)
{
    public T Read(ref MessagePackReader reader);
    public void Write(ref MessagePackWriter writer, T value);
}
public sealed class GameActionDescriptor<TRequest, TResult>(int tag, string name,
    PayloadCodec<TRequest> request, PayloadCodec<TResult> result) { public int Tag { get; } public string Name { get; } … }
public sealed class GameEventDescriptor<T>(int tag, string name, PayloadCodec<T> payload) { … }
public sealed class EntityMessageDescriptor<T>(int tag, string name, PayloadCodec<T> payload) { … }
public sealed class DataTableDescriptor<TRow>(string name, string assetId, string keyField,
    JsonRowReader<TRow> readRow, Func<TRow, string> keyOf) { … }
public sealed class ServerComponentDescriptor<T>(string name, PayloadReader<T> readBlob) { … }
public sealed record GameErrorDef(string Code, string Key);

/// <summary>Implemented by each Game's generated GameProtocol class.</summary>
public interface IGameProtocol
{
    int ProtocolVersion { get; }
    string SchemaHash { get; }
    /// <summary>Every tag the protocol defines, with its kind and name (startup validation).</summary>
    IReadOnlyList<GameTagInfo> Tags { get; }
}
public sealed record GameTagInfo(int Tag, string Kind, string Name);
```

The generated file (`namespace <csNamespace>`) holds `sealed partial class` records for structs
(PascalCase properties, `init` setters), enums, a static `GameProtocol : IGameProtocol` with
`GameProtocol.Instance` and one static descriptor per action, event, Entity message, table and
server Component (`GameProtocol.CollectMarble`, `GameProtocol.ItemsTable`, …), static
`GameErrorDef` fields per declared error (`GameProtocol.CollectMarbleErrors.NotInReach`), and
explicit read/write methods with the schema's limits (a limit breach throws
`ProtocolMessageException`, as the engine codec does). The engine's built-in descriptors live in
`ToyArtEngine.Server.Gameplay.EngineActions` (hand-written or generated by stream A; same shape).

---

## 5. Server: the Level on the server, spawns, networked Entities (NET-27, ADR 0074)

### 5.1 `networked` Component (TS, `@toyart/net`)

```ts
export const Networked: ComponentDefinition; // "networked", authored: true, persist: true, version 1
// {
//   simulation: "delegated" | "server";   // default "delegated"
//   transferable: boolean;                 // default false: Players may request ownership
//   persist: boolean;                      // default false: state saved with the Game World
// }
```

Registered by the net Plugin's schema registration even offline (Level documents validate). It is
part of the engine catalog and JSON Schemas (codegen).

### 5.2 Project content and the Level catalog (server, internal)

- `ProjectContentReader.TryRead(string assetId, out string json)`: (1) the Project document store
  (Files mode: the Content Folder; Database mode: the latest revision) when it has the Asset;
  (2) else the served client's `content/assets.manifest.json` → the file it names (the embedded
  client in Release, `Project:ContentRoot` in Development); (3) else not found.
- `ILevelCatalog.Get(string levelKey) → LevelInfo` (cached per key and document revision): parses
  the Level and the Prefabs its networked Entities use. A key that is not an Asset ID, or a Level
  that is not found, gives `LevelInfo.Code(levelKey)` (empty: M09 behaviour). A document that fails
  to parse gives the empty info plus a TAE8918 warning (once per key and revision).

```csharp
internal sealed record LevelInfo(string Key, bool FromDocument, ChunkKey Chunk, string SpawnPointName,
    IReadOnlyList<SpawnPointInfo> SpawnPoints, IReadOnlyList<NetworkedEntityInfo> NetworkedEntities);
internal sealed record SpawnPointInfo(string Name, Vector3d Position, QuaternionD Rotation);
internal sealed record NetworkedEntityInfo(string StableId, string Prefab, Vector3d Position,
    QuaternionD Rotation, NetworkedSettings Settings);
internal sealed record NetworkedSettings(bool Delegated, bool Transferable, bool Persist);
```

- An Entity is networked when its Level entry has `networked`, or its `$prefab`'s root has it (the
  entry's fields win field by field). Position and rotation come from the entry's `transform`,
  else the Prefab root's. Nested Prefab instances inside Prefabs are not networked in M10.
- Spawn points: entries with `spawnPoint { name }`; the Level's `settings.spawnPoint` (default
  `"default"`) picks the name.

### 5.3 Room start and networked Entities

- When a Room opens (and on a Level change, §11.1), the Room loads `LevelInfo` and the Game World
  (§10) **before** its first Tick for that Level (on the creating connection's task, or off-thread
  for a Level change). Each networked Entity becomes a `ServerEntity` with a Net Id, `StableId`,
  `Prefab`, `Level`, the Level transform (or the persisted state, §10.3), Owner 0, and its
  settings. Entities removed by the Game World's Edit Layer are not created; networked Entities
  placed by it are (§10.4).
- `EntitySpawn.stableId` carries the Stable ID. Clients bind the Entity with that `uid` (§12.3).

### 5.4 Player spawn (NET-27)

On join (and on `LevelStart`) the Room places the Player Character record:

1. a Player save for (Account, Game World) whose Level equals the Room's Level → its transform;
2. else, when the `LevelInfo` has spawn points of the Level's spawn point name → the next one in
   round-robin order (per Room);
3. else unplaced (M09: the Owner's first update places it).

The placed transform goes into `RoomJoined.spawn` (or `LevelStart.spawn`). The client teleports
its Player Character there before its first owned update (§12.3); that update is checked like any
other (no exemption). On leave (Rooms), the Player Character is despawned and the Player save
written (§10.5).

### 5.5 Room seams (stream A wires them in `Room.cs`)

```csharp
// Apply(command) dispatches the new commands to:
partial void ApplyGameAction(GameActionCommand command, long nowMs);          // B2
partial void ApplyGameContinuation(GameContinuationCommand command, long nowMs); // B2
partial void ApplyEntityMessage(EntityMessageCommand command, long nowMs);    // B1
partial void ApplyOwnershipRequest(OwnershipCommand command, long nowMs);     // B1 (request and release)
partial void ApplyLevelReady(LevelReadyCommand command, long nowMs);          // B1
partial void ApplyLevelLoaded(LevelLoadedCommand command, long nowMs);        // B1
partial void ApplyPing(PingCommand command, long nowMs);                      // B1 (RTT)
// Tick(nowMs) calls, in this order, after draining the inbox and expiring grace windows:
partial void TickAuthority(long nowMs);    // B1: delegation, idle releases, Level flow timeouts
partial void TickGameplay(long nowMs);     // B2: action timeouts
partial void TickPersistence(long nowMs);  // B3: flush when due
// then SendSnapshots (B1: interest), ServerTick++, CloseWhenEmpty
// Join/leave/disconnect hooks:
partial void OnMemberJoined(RoomMember member, long nowMs);    // B1 spawns; B2 sends InventoryChanged; B3 EditOps full
partial void OnMemberLeaving(RoomMember member, long nowMs);   // B1 ownership; B3 Player save
partial void OnMemberDisconnected(RoomMember member, long nowMs); // B1 delegation
```

C# allows one implementation per `partial void`; where two streams need the same hook, stream A
splits it into per-stream hooks (`OnMemberJoinedAuthority`, `OnMemberJoinedGameplay`,
`OnMemberJoinedPersistence`, and likewise for leaving), called in that order.

---

## 6. Ownership Transfer, delegated simulation, Owner-routed messages (NET-09, NET-25, NET-26)

### 6.1 Server Entity fields (stream A adds to `ServerEntity`)

`StableId` (string, "" for Player Characters), `Delegated`, `Transferable`, `Persist`,
`HeldByPlayerId` (0 = not held by request), `OwnerChangedTick`, `LastOwnerChangeMs`,
`LastOwnedUpdateMs`, `IsPlayerCharacter`, `ChunkKeyId` (packed, for the index). `OwnerPlayerId`
becomes settable (only through the Room's ownership methods).

### 6.2 Request and release

`RequestOwnership{requestId, netId}` is applied in inbox order. Checks, in order:

| Check                                                                                      | Denied with                         |
| ------------------------------------------------------------------------------------------ | ----------------------------------- |
| Entity unknown, or a Player Character                                                      | `code: TAE8926` (`notTransferable`) |
| `Transferable` false                                                                       | TAE8926                             |
| `HeldByPlayerId` is another Player                                                         | TAE8927 (`held`)                    |
| Requester's Player Character unplaced, or farther than `MaxOwnershipDistance` (4 m, TUNED) | TAE8928 (`tooFar`)                  |
| Less than `OwnershipCooldown` (250 ms, TUNED) since the last owner change                  | TAE8929 (`cooldown`)                |
| Requester already owns it                                                                  | granted again (idempotent)          |

A grant sets Owner = requester, `HeldByPlayerId` = requester, and sends
`OwnershipChanged{requestId, granted: true, reason: requested, state}` (the last accepted state) to
the requester; a delegate that lost it gets `OwnershipChanged{requestId: 0, ownerPlayerId:
requester, granted: false, reason: revoked}`; everyone else sees `EntityUpdate.owner` in the next
Snapshot (owner changes are never delayed by tiers). A denial answers `OwnershipChanged{granted:
false, reason: denied, code}`. **The first valid request in a Tick wins; later requests in the same
Tick fail the held check.**

`ReleaseOwnership{requestId, netId}` by the Owner (else denied, TAE8930): `HeldByPlayerId` = 0,
then the default authority: delegated → assigned by §6.3 in the same Tick (may be the releaser);
server → Owner 0. Answer: `OwnershipChanged{granted: true, reason: released}` to the releaser. An
owned update in the same Tick before the release is applied first (inbox order), so a throw's
velocity reaches the next Owner.

A held Entity whose Owner sent no owned state for it for `HeldIdleTimeout` (30 s, TUNED) is
released (`reason: idle`). A Player who leaves or drops releases what it holds at once
(`ownerLeft`).

### 6.3 Delegated simulation

- RTT: each `Ping.rttMs` sets `RoomMember.RttMs` (0 = unknown, ranked after every known value).
- Each Tick, every delegated Entity whose Owner is 0 or not a connected member gets the connected,
  synced member with a placed Player Character and the lowest RTT (ties: lowest Player id). The new
  Owner receives `OwnershipChanged{requestId: 0, granted: true, reason: delegated | ownerLeft,
  state}`; others see `EntityUpdate.owner`. No connected candidate → Owner 0 (dormant), no message.
- Assignments do not change when a lower-RTT member joins.
- A member's `DisconnectedCommand` triggers reassignment in the same Tick (exit criterion: within
  1 s).

### 6.4 Owned updates for non-character Entities

`OwnedUpdate.entities` may carry any Entity the sender owns (up to 32). Validation is M09 §9.8 with
the per-Entity step origin; `Correction` applies to any owned Entity. `prefab` and `level` are
ignored for networked Level Entities (fixed by the Level).

### 6.5 Owner-routed Entity messages (NET-26)

`EntityMessage{netId, messageTag, payload}`:

1. Unknown Net Id → dropped (debug log, TAE8931, counted).
2. A registered `IEntityMessageHandler<T>` for the tag (§8.4) runs on the Room thread; its verdict
   `Deliver`, `Drop` or `Consumed`. An unregistered Game tag is delivered unchanged (the payload
   is not decoded by the server).
3. `Deliver`: Owner is a connected Player → `EntityMessageDelivery{serverTick, fromPlayerId,
   netId, messageTag, payload}` to its connection in this Tick, before the Snapshot. Owner 0 or not
   connected → dropped (TAE8931 debug).

Messages are delivered in the order the Room applied them.

---

## 7. Interest Management and the spatial index (NET-11, WLD-13)

### 7.1 Server

- `ChunkIndex` (Rooms): `Dictionary<long, HashSet<uint>>` from packed Chunk Key to Net Ids, updated
  when a stored transform changes Chunk, on spawn and despawn.
- A member's centre is the Chunk of its Player Character. Relevant: Entities in Chunks with
  Chebyshev distance ≤ `InterestRadius` (2, TUNED) from the centre, plus every Entity the member
  owns. No placed Player Character → nothing relevant.
- Tiers: distance ≤ 1 every Tick; ≥ 2 only when `ServerTick % FarUpdateInterval == 0` (2, TUNED).
  Spawns, despawns and owner changes are never delayed.
- Leaving relevance despawns the Entity from that member's baseline (`despawns`).
- `Realtime:Interest:Enabled = false` restores M09 (everything to everyone).

### 7.2 Client (`@toyart/world`)

```ts
export interface SpatialEntry {
  readonly entity: EntityId;
  readonly chunkId: number;
}
export class SpatialIndex {
  constructor(options?: { readonly cellSize?: number }); // default 8 m (TUNED)
  set(entity: EntityId, position: Readonly<Vec3>): void; // insert or move
  delete(entity: EntityId): void;
  inChunk(key: ChunkKey, out?: EntityId[]): EntityId[];
  near(position: Readonly<Vec3>, radius: number, out?: EntityId[]): EntityId[];
  readonly size: number;
}
/** Resource "spatialIndex": every root Entity with `networked` or `netEntity`, kept up to date in postTick by System `world.spatialIndex`. */
export const SpatialIndexResource: ResourceDefinition;
```

`near` returns Entities within `radius` of `position` (exact distance), nearest first. The System
reuses arrays (no per-Tick allocation in the steady state; an alloc gate covers it).

---

## 8. Game Actions and Rule Handlers (NET-17, SRV-15, SEC-08)

### 8.1 Flow

1. Client: `GameAction{requestId, actionTag, payload}`; pending until the result or
   `timeoutMs` (default 15 s, TUNED; TAE8113).
2. Server receive task: envelope decode (§1 inv. 3) → `GameActionCommand` to the Player's Room.
   Not in a Room → `GameActionResult{ok: false, error: TAE8111-like engine error}` with code
   TAE8919 and key `engine.errors.notInRoom`.
3. Room: tag unknown → TAE8919 (`engine.errors.unknownAction`); more than
   `MaxPendingActionsPerPlayer` (8) pending → TAE8924; cooldown or rate refused → TAE8921;
   `RequirePlacedCharacter` and unplaced → TAE8921; payload fails the Game codec → TAE8920.
4. The handler runs (§8.3). Its outcome → `GameActionResult{ok, payload | error}` to the caller.
   A thrown exception → TAE8923 (logged with the action name, Player and exception); not completed
   within `GameActionTimeout` (10 s) → TAE8922 (a later completion is ignored).

### 8.2 Public API (`ToyArtEngine.Server.Gameplay`)

```csharp
public interface IGameActionHandler<TRequest, TResult>
{
    ValueTask<GameActionOutcome<TResult>> HandleAsync(GameActionContext context, TRequest request);
}

public readonly struct GameActionOutcome<TResult>
{
    public bool Ok { get; }
    public TResult? Result { get; }
    public GameError? Error { get; }
    public static GameActionOutcome<TResult> Success(TResult result);
    public static GameActionOutcome<TResult> Failure(GameError error);
    public static implicit operator GameActionOutcome<TResult>(TResult result);
    public static implicit operator GameActionOutcome<TResult>(GameError error);
}

public sealed record GameError(string Code, string Key, IReadOnlyDictionary<string, string>? Params = null)
{
    public static GameError From(GameErrorDef def, params (string Name, string Value)[] parameters);
}

public sealed class GameActionContext
{
    public IGameRoom Room { get; }
    public IRoomPlayer Player { get; }
    public uint ServerTick { get; }          // when the action started
    public long ServerTimeMs { get; }
    public CancellationToken Aborted { get; } // cancelled at timeout or Room close
}

public sealed class GameActionOptions
{
    public TimeSpan Cooldown { get; set; } = TimeSpan.Zero;   // per Player
    public int MaxPerSecond { get; set; } = 10;                // per Player, token bucket
    public bool RequirePlacedCharacter { get; set; } = true;
}

public interface IGameRoom
{
    string Id { get; }
    string Level { get; }
    string WorldId { get; }                 // "" when persistence is off
    uint ServerTick { get; }
    long ServerTimeMs { get; }
    IReadOnlyList<IRoomPlayer> Players { get; }
    IRoomEntities Entities { get; }
    IEditLayers Edits { get; }
    IGameTables Tables { get; }
    void SendEvent<T>(GameEventDescriptor<T> gameEvent, T payload, IRoomPlayer? to = null); // null = every member
    /// <summary>Starts a Level change (§11.1); completes when the new Level is loaded on the server.</summary>
    Task ChangeLevelAsync(string level, LevelChangeReason reason = LevelChangeReason.Change);
}

public interface IRoomPlayer
{
    int PlayerId { get; }
    string AccountId { get; }
    string DisplayName { get; }
    bool Connected { get; }
    int RttMs { get; }
    uint CharacterNetId { get; }
    Vector3d? CharacterPosition { get; }   // null while unplaced
    IInventory Inventory { get; }
    IPlayerData Data { get; }
}

public readonly record struct Vector3d(double X, double Y, double Z) { public double DistanceTo(Vector3d other); }
public readonly record struct QuaternionD(double X, double Y, double Z, double W) { public static QuaternionD Identity { get; } }

public readonly record struct RoomEntityInfo(uint NetId, string StableId, string Prefab,
    int OwnerPlayerId, bool Placed, Vector3d Position, QuaternionD Rotation);

public interface IRoomEntities
{
    bool TryGet(uint netId, out RoomEntityInfo entity);
    bool TryGetByStableId(string stableId, out RoomEntityInfo entity);
    IReadOnlyList<RoomEntityInfo> Near(Vector3d position, double radiusMeters);
    bool TryReadComponent<T>(uint netId, ServerComponentDescriptor<T> component, [MaybeNullWhen(false)] out T value);
    /// <summary>Moves ownership as a Rule Handler decides (bypasses the request checks).</summary>
    void SetOwner(uint netId, int ownerPlayerId);
}

public interface IPlayerData
{
    bool TryGet<T>(string key, PayloadCodec<T> codec, [MaybeNullWhen(false)] out T value);
    void Set<T>(string key, PayloadCodec<T> codec, T value);   // saved with the Player save
    bool Remove(string key);
}

public interface IGameTables
{
    IReadOnlyDictionary<string, TRow> Get<TRow>(DataTableDescriptor<TRow> table); // TAE8925 at startup if missing
}

public interface IEntityMessageHandler<T>
{
    EntityMessageVerdict Handle(EntityMessageContext context, T message);
}
public enum EntityMessageVerdict { Deliver, Drop, Consumed }
public sealed class EntityMessageContext { public IGameRoom Room { get; } public IRoomPlayer Sender { get; } public RoomEntityInfo Target { get; } }

public interface IRoomHooks   // optional, any number
{
    ValueTask OnPlayerJoinedAsync(IGameRoom room, IRoomPlayer player) => ValueTask.CompletedTask;
    ValueTask OnPlayerLeftAsync(IGameRoom room, IRoomPlayer player) => ValueTask.CompletedTask;
    ValueTask OnLevelStartedAsync(IGameRoom room) => ValueTask.CompletedTask;
}

public static class ToyArtGameplayExtensions
{
    public static ToyArtEngineBuilder AddGameProtocol(this ToyArtEngineBuilder builder, IGameProtocol protocol);
    public static ToyArtEngineBuilder AddGameActionHandler<TRequest, TResult, THandler>(this ToyArtEngineBuilder builder,
        GameActionDescriptor<TRequest, TResult> action, Action<GameActionOptions>? configure = null)
        where THandler : class, IGameActionHandler<TRequest, TResult>;
    public static ToyArtEngineBuilder AddEntityMessageHandler<T, THandler>(this ToyArtEngineBuilder builder,
        EntityMessageDescriptor<T> message) where THandler : class, IEntityMessageHandler<T>;
    public static ToyArtEngineBuilder AddDataTable<TRow>(this ToyArtEngineBuilder builder, DataTableDescriptor<TRow> table);
    public static ToyArtEngineBuilder AddItemCatalog<TCatalog>(this ToyArtEngineBuilder builder) where TCatalog : class, IItemCatalog;
    public static ToyArtEngineBuilder AddRoomHooks<THooks>(this ToyArtEngineBuilder builder) where THooks : class, IRoomHooks;
}
```

- Handlers are resolved from DI once per Room (singletons by default; a Game may register them
  scoped to the Room by lifetime `Scoped`: one scope per Room).
- Startup validation (in `MapToyArtEngine`, TAE8925, the host fails to start): two handlers for one
  tag; a handler for a tag no registered protocol defines; a Game protocol with a tag below 10000;
  two protocols sharing a tag; a registered data table the content does not have or that does not
  parse.

### 8.3 Room synchronization context

While the Room ticks, `SynchronizationContext.Current` is a `RoomSynchronizationContext`; `Post`
enqueues a `GameContinuationCommand` into the Room's inbox, so continuations run on the Room
thread in a later Tick (or the same Tick if posted before the drain finished; never re-entrantly).
`ConfigureAwait(false)` inside a handler leaves the Room thread; touching Room state afterwards is
a programming error, detected in Development by an `InvalidOperationException` from the context
APIs ("not on the Room thread", TAE8923).

### 8.4 Sanity checks (SEC-08)

Engine checks before a handler: rate (`MaxPerSecond`), cooldown, pending limit, placed Player
Character. Helpers for preconditions inside handlers: `context.Player.CharacterPosition`,
`context.Room.Entities.Near(...)`, `TryGet` + `DistanceTo`. Existing speed and teleport checks
(SRV-17) stay as in M09.

### 8.5 Data tables (AST-17)

- File: a Data Document `content/tables/<name>.table.json`: `{ "type": "table", "formatVersion": 1,
  "id": "table.<name>", "table": "<camelName>", "rows": [ … ] }` (canonical JSON). The Asset kind
  `dataTable` joins the Asset Manifest (`deno task assets:import` handles `*.table.json`).
- Client: `game.tables.get(descriptor)` (§13.3). Server: `AddDataTable` loads the table at startup
  through `ProjectContentReader`; rows failing the row reader fail startup with TAE8925 naming the
  row index and field.

### 8.6 Built-in actions

| Tag | Action             | Who                                                                                                                     | Effect                                                                                                        |
| --- | ------------------ | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 100 | `ChangeLevel`      | the host (§11.1) when `Realtime:LevelChange` is `Host`; any Player when `AnyPlayer`; nobody when `ServerOnly` (TAE8932) | §11.1                                                                                                         |
| 101 | `SaveNow`          | any Player, cooldown 5 s (TUNED)                                                                                        | queues this Player's save and the Game World's dirty state, answers after the writer committed; event `Saved` |
| 110 | `InventoryMove`    | the Player                                                                                                              | §9                                                                                                            |
| 111 | `InventoryDiscard` | the Player                                                                                                              | §9                                                                                                            |

---

## 9. Inventory (GPK-08)

```csharp
public readonly record struct InventorySlotState(string ItemId, int Count);   // empty: ("", 0)
public sealed record InventoryChange(int Added, int Removed, int Overflow);
public interface IInventory
{
    int SlotCount { get; }                                // Inventory:Slots (24)
    IReadOnlyList<InventorySlotState> Slots { get; }
    uint Revision { get; }
    int Count(string itemId);
    InventoryChange Add(string itemId, int count);        // fills existing stacks, then empty slots; Overflow = not added
    InventoryChange Remove(string itemId, int count);     // all-or-nothing: Removed 0 when fewer are held
    GameError? RemoveAt(int slot, int count);
    GameError? Move(int fromSlot, int toSlot, int count); // move, stack (same item, up to max), split (count < stack), swap (different items, whole stacks)
}
public interface IItemCatalog
{
    bool Exists(string itemId);
    int MaxStack(string itemId);
}
```

- Default `IItemCatalog`: every non-empty id ≤ 64 characters exists, max stack `Inventory:DefaultMaxStack`
  (99). `Add` of an unknown item → no change and TAE8936 from the built-in actions.
- Errors: invalid slot TAE8933 (`engine.inventory.invalidSlot`), not enough TAE8934
  (`engine.inventory.notEnough`), full (no room for a move or split) TAE8935
  (`engine.inventory.full`).
- Every change bumps `Revision` and sends `InventoryChanged{revision, slots}` to the Player at the
  end of the Tick (one event per Tick at most). The whole inventory is sent on join.
- Inventories are part of the Player save (§10.5).

---

## 10. Persistence, Edit Layers, Saves, graceful shutdown (SRV-12, PROC-27, WLD-06, SRV-25)

### 10.1 Options (`ToyArt:Persistence`)

| Option               | Default | Meaning                                                                 |
| -------------------- | ------- | ----------------------------------------------------------------------- |
| `Scope`              | `Level` | `Level`: Game World id = the Room's Level key; `None`: nothing persists |
| `FlushInterval`      | 10 s    | Room dirty-state flush period (TUNED, ≥ 1 s)                            |
| `ShutdownTimeout`    | 10 s    | budget for §10.7 (the host's `ShutdownTimeout` is raised to this + 5 s) |
| `MaxEditOpsPerChunk` | 4096    | more ops in one Chunk fail with TAE8940                                 |

### 10.2 Migration `0002_persistence.sql`

```sql
CREATE TABLE world_entities (
  world_id   TEXT NOT NULL,
  stable_id  TEXT NOT NULL,
  prefab     TEXT NOT NULL,
  chunk_x    INTEGER NOT NULL, chunk_z INTEGER NOT NULL,
  x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL,          -- Chunk-local x, z; absolute y (metres)
  qx REAL NOT NULL, qy REAL NOT NULL, qz REAL NOT NULL, qw REAL NOT NULL,
  components BLOB NOT NULL,                                    -- MessagePack array of [name, bytes]
  updated_at TEXT NOT NULL,
  PRIMARY KEY (world_id, stable_id)
);
CREATE TABLE edit_ops (
  world_id   TEXT NOT NULL,
  chunk_x    INTEGER NOT NULL, chunk_z INTEGER NOT NULL,
  seq        INTEGER NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('place','remove','modify','terrain','kitPiece')),
  stable_id  TEXT NOT NULL,
  prefab     TEXT NOT NULL DEFAULT '',
  x REAL, y REAL, z REAL, qx REAL, qy REAL, qz REAL, qw REAL,
  components BLOB NOT NULL,                                    -- MessagePack array of [name, bytes]
  author_account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (world_id, chunk_x, chunk_z, seq)
);
CREATE TABLE player_saves (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  world_id   TEXT NOT NULL,
  level      TEXT NOT NULL,
  chunk_x    INTEGER NOT NULL, chunk_z INTEGER NOT NULL,
  x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL,
  qx REAL NOT NULL, qy REAL NOT NULL, qz REAL NOT NULL, qw REAL NOT NULL,
  inventory  BLOB NOT NULL,                                    -- MessagePack array of [itemId, count]
  data       BLOB NOT NULL,                                    -- MessagePack array of [key, bytes]
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_id, world_id)
);
```

With `MigrationHashes` entry, `Fixtures/Database/after-0002.sql`, and repositories
`WorldEntityRepository`, `EditOpRepository`, `PlayerSaveRepository` (internal, M06 §8.4 rules).
Component blobs are stored by Component **name** (Room tables are per Room).

### 10.3 Loading

- Game World (`IWorldStore.LoadAsync(worldId)` → edit ops by Chunk and seq, persisted Entity
  states): when a Room opens and on a Level change, off the Room thread (§5.3). A load failure
  (TAE8938) opens the Room without persistence for that World (logged error; no writes, so nothing
  is overwritten).
- Player save (`IPlayerSaveStore.LoadAsync(accountId, worldId)`): on the connection task before
  the `JoinCommand` is posted (and before `LevelReady` is applied in a Level change, by the Room
  starting a load and waiting for `PlayerSaveLoadedCommand`). The inventory and data go into the
  Room member; the transform into §5.4.

### 10.4 Edit Layers (PROC-27)

```csharp
public sealed record EditOperation(ChunkKey Chunk, uint Seq, EditOpKind Kind, string StableId, string Prefab,
    Vector3d? Position, QuaternionD? Rotation, IReadOnlyDictionary<string, byte[]> Components);
public interface IEditLayers
{
    /// <summary>Places a Prefab instance; returns its Stable ID (generated "e-<base32>" unless given).</summary>
    string Place(string prefab, Vector3d position, QuaternionD? rotation = null, string? stableId = null,
        IReadOnlyDictionary<string, byte[]>? components = null);
    /// <summary>Removes a Level or placed Entity by Stable ID; false when unknown.</summary>
    bool Remove(string stableId);
    /// <summary>Sets Component blobs (save encoding) on a Level or placed Entity.</summary>
    bool Modify(string stableId, IReadOnlyDictionary<string, byte[]> components);
    IReadOnlyList<EditOperation> All { get; }   // in Chunk, then seq order
}
```

- Ops are applied by the Room immediately: `place` of a Prefab whose root is networked creates a
  `ServerEntity` (Net Id, Stable ID); `remove` despawns a networked Entity with that Stable ID;
  `modify` updates stored blobs of a networked Entity.
- Replication: on join (and `LevelStart`) the member gets `EditOps{worldId, full: true, ops: all}`
  (split over several messages of ≤ 4096 ops; only the first has `full`); each new op goes to every
  member in an `EditOps{full: false}` in the Tick it was made (no interest filtering in M10).
  Component ids in ops use the Room's name table (names are declared on demand).
- Clients apply ops in order (§12.3). Ops persist through the writer (§10.6).

### 10.5 Player saves (WLD-06)

- Content: the Room's Level, the Player Character's last accepted transform, the inventory, the
  `IPlayerData` entries.
- Written: at the flush interval when dirty (moved, inventory or data changed), at once when the
  Player leaves or its grace window ends, on `SaveNow`, and at shutdown.
- "Continue" in Rooms is joining the same Game World again: §5.4 places the Player at the saved
  position, the inventory comes back, the Game World's ops and Entities are applied. Guests of
  `persistent: false` sessions are saved like everyone (their Account row exists until removed).

### 10.6 Writer

- One `PersistenceWriter` (hosted service) with a bounded channel (1024 batches); each Room's
  `TickPersistence` builds an immutable `PersistenceBatch` of its dirty records every
  `FlushInterval` (and on demand) and posts it; the writer commits a batch in one transaction.
  A failed write logs TAE8937 and re-queues the batch once; the Room keeps the records dirty until
  the writer confirms (`PersistenceCommittedCommand`).
- Metrics: `toyart.persistence.flush.duration`, `toyart.persistence.batches`, `toyart.persistence.failures`.

### 10.7 Graceful shutdown (SRV-25)

On `ApplicationStopping`:

1. New `/ws` upgrades and `Hello`s are refused (`Refused{shuttingDown, TAE8917}`); HTTP keeps
   serving until the host stops.
2. Every Room gets a `ShutdownCommand`: final batch of all dirty records plus every member's Player
   save, then `Disconnect{serverShutdown}` to its members; the tick loops stop.
3. The writer drains every queued batch.
4. Connections close (1001). Steps 2–4 finish within `ShutdownTimeout`; past it, TAE8939 lists what
   was not written.

The client treats `Disconnect{serverShutdown}` like a dropped connection (reconnect with backoff);
after a restart its Welcome does not resume, and the engine rejoins by Room id, then QuickJoins the
same Level (M09 §11.3), which spawns it at its saved position.

---

## 11. Room Level flow and invite links (NET-28, NET-29)

### 11.1 Level change

- Started by the built-in action `ChangeLevel` (§8.6) or `IGameRoom.ChangeLevelAsync`. The host is
  the Player of the Account that created the Room; if that Player left, the member who joined
  earliest (`RoomJoined.hostPlayerId` names it; 0 in single-player is the only Player).
- Server steps:
  1. The Room validates the key (M09 pattern, TAE8932 otherwise) and marks a change in progress
     (a second request while one runs → TAE8932).
  2. Off the Room thread: load `LevelInfo` and the new Game World (§10.3); then
     `LevelLoadedCommand`.
  3. Room: queue a final batch for the old World; despawn every networked and Player Character
     Entity; switch `Level`, `WorldId`; create the new networked Entities; `changeId++`; send
     `LevelChange{changeId, level, reason, readyTimeoutMs}` to every member; reset baselines.
  4. `LevelReady{changeId}` from a member marks it ready (a stale `changeId` is ignored). When every
     connected member is ready, or `LevelReadyTimeout` (30 s, TUNED) passed, each ready member gets
     its spawn (§5.4) and `LevelStart{changeId, level, worldId, spawn, serverTick}` plus
     `EditOps{full}`; members that become ready later get theirs when they report. Timeout logs
     TAE8941 with the members still loading.
- Members joining during a change get `RoomJoined{levelChangeId}` for the new Level and follow
  steps 4 as if they had received `LevelChange`.
- `RoomInfo.level` reports the new Level from step 3.

### 11.2 Client

- On `LevelChange` the engine requests the Level (fade transition), stops sending owned updates,
  and after loading sends `LevelReady`; the `waitingForPlayers` Screen shows until `LevelStart`.
- On `LevelStart` it teleports the Player Character to `spawn` (if any), resumes owned updates and
  hides the Screen.
- On `RoomJoined` for a Level other than the loaded one, the engine loads the Room's Level first
  (quick join already uses the current Level, so this happens for invite links and Room ids).

### 11.3 Invite links

- `game.room.inviteLink()` → `${location.origin}${location.pathname}#join=${joinCode}` while in a
  Room (private Rooms included), else `null`.
- With `join: "quick"`, a `#join=CODE` fragment joins that Room (M09); with no Session the glue
  signs in a guest first (tab-scoped with `#tab-guest`). After the join succeeds (or fails with
  `notFound`, then QuickJoin as before), the engine removes `join=…` from the fragment with
  `history.replaceState`, keeping other fragment parts.

---

## 12. Client: `@toyart/net` additions

### 12.1 Descriptors and payload codecs

```ts
export interface PayloadCodec<T> {
  encode(value: T, writer: MessagePackWriter): void;
  decode(reader: MessagePackReader): T; // throws TAE8114 on a schema violation
}
export interface GameErrorDef {
  readonly code: string;
  readonly key: string;
}
export interface GameActionDescriptor<Req, Res> {
  readonly kind: "gameAction";
  readonly tag: number;
  readonly name: string;
  readonly request: PayloadCodec<Req>;
  readonly result: PayloadCodec<Res>;
}
export interface GameEventDescriptor<T> {
  readonly kind: "gameEvent";
  readonly tag: number;
  readonly name: string;
  readonly payload: PayloadCodec<T>;
}
export interface EntityMessageDescriptor<T> {
  readonly kind: "entityMessage";
  readonly tag: number;
  readonly name: string;
  readonly payload: PayloadCodec<T>;
}
export interface DataTableDescriptor<Row> {
  readonly kind: "dataTable";
  readonly name: string;
  readonly assetId: string;
  readonly key: string;
  parseRow(value: unknown, path: string, problems: DocumentProblem[]): Row | null;
}
export { MessagePackReader, MessagePackWriter }; // the existing wire classes, now public
export interface GameErrorInfo {
  readonly code: string;
  readonly key: string;
  readonly params: Readonly<Record<string, string>>;
}
/** TAE8112: a Game Action failed on the server. */
export class GameActionError extends ToyArtError {
  readonly action: string;
  readonly gameError: GameErrorInfo;
}
// Built-in descriptors (§3): ChangeLevel, SaveNow, InventoryMove, InventoryDiscard, Saved, InventoryChanged
```

### 12.2 `RealtimeClient` additions

```ts
interface RealtimeClient {
  callAction<Req, Res>(
    action: GameActionDescriptor<Req, Res>,
    request: Req,
    options?: { readonly timeoutMs?: number },
  ): Promise<Res>;
  readonly pendingActions: number;
  onEvent<T>(
    event: GameEventDescriptor<T>,
    handler: (payload: T, serverTick: number) => void,
  ): () => void;
  sendEntityMessage<T>(netId: number, message: EntityMessageDescriptor<T>, payload: T): void;
  requestOwnership(netId: number): Promise<OwnershipOutcome>;
  releaseOwnership(netId: number): Promise<OwnershipOutcome>;
}
export interface OwnershipOutcome {
  readonly granted: boolean;
  readonly ownerPlayerId: number;
  readonly reason: OwnershipReason;
  readonly code: string; // "" when granted
}
```

- `callAction` rejects with `GameActionError` (TAE8112) for `ok: false`, TAE8113 on timeout,
  TAE8111 when not connected, TAE8114 when the result payload does not decode; a lost connection
  rejects pending actions like other requests (M09 note C1, `connectionLost`).
- `Ping.rttMs` = `clock.rttMs` rounded (0 before the first sample).
- Events and Entity message deliveries for unregistered tags are ignored (debug log).

### 12.3 Replication changes (plugin `net`)

- **Many owned Entities.** `ReplicationState` keeps one owned record per owned Net Id (the Player
  Character and any granted or delegated Entity); `OwnedUpdate` carries all of them (≤ 32; more
  are sent in turn across sends).
- **Binding.** A spawn with `stableId` binds the Entity whose `uid` equals it in the current World
  (Level or Edit Layer placed): adds `netEntity`; if the Owner is another Player or 0 → adds
  `netRemote` and makes a `dynamic` `rigidBody` `kinematicPosition` (the original kind is kept in
  `netRemote.restoreKind`, a new field: Component version 2 with a migration-free default `""`).
  No Entity with that `uid` → the record is kept, not materialized (TAE8115 once per Stable ID).
- **Holding.** While in a Room, a `networked` Entity without `netEntity` gets `netRemote`
  (kinematic) so it does not simulate before it is bound; offline nothing changes.
- **Ownership arrives** (`OwnershipChanged{granted}` to this client, or a delegation): remove
  `netRemote`, restore the body kind, teleport to `state.transform`, set `rigidBody.velocity` from
  `state.velocity` (when the body is dynamic), write the blobs, add an owned record (first update
  carries a teleport hint). **Ownership leaves** (`EntityUpdate.owner` ≠ me, `revoked`, or release
  granted): add `netRemote`, make it kinematic, drop the owned record.
- **Leaving interest** (`despawns` of a bound Entity): unbind (remove `netEntity`), keep
  `netRemote` (frozen). Unbound copies (no Stable ID) are despawned as in M09.
- **Spawn.** `RoomJoined.spawn` / `LevelStart.spawn` teleport the Player Character
  (`applyCorrection`) before its registration sends the first update.
- **Edit ops.** `EditOps` are applied in `net.receive` in order: `place` → `spawnPrefab(world,
  prefab, { id: stableId, at, rotation, patch: decoded blobs })` (Prefab not loaded → TAE8116 once
  per op, skipped); `remove` → despawn the Entity with that `uid`; `modify` → decode and write the
  Components. Applied per `worldId` only when `worldId` matches the Room's current World; `full`
  despawns Entities placed by earlier ops first. Edit-placed Entities carry `editPlaced` (marker,
  `authored: false`, `persist: false`).
- **Entity messages.** `onEntityMessage` handlers run inside `net.receive` with the World, the
  bound Entity (deliveries for unbound Net Ids are dropped), the payload and `fromPlayerId`.
  `sendEntityMessage` to an Entity this client owns delivers locally in the next `net.receive`
  without sending.

```ts
/** The local owner relation of an Entity: "local", "remote" (another Player or the server), or "none" (not replicated). */
export function ownershipOf(world: World, entity: EntityId): "local" | "remote" | "none";
export const EditPlaced: ComponentDefinition; // "editPlaced": {}
```

---

## 13. Engine: `game.room`, `game.actions`, tables, Screens, automation

### 13.1 `game.room` additions

```ts
interface GameRoom {
  readonly worldId: string | null;
  readonly hostPlayerId: number | null;
  readonly isHost: boolean;
  readonly levelFlow: { readonly phase: "idle" | "loading" | "waiting"; readonly changeId: number };
  readonly inventory: InventoryView;
  inviteLink(): string | null;
  changeLevel(level: string, reason?: "change" | "restart" | "roundEnd"): Promise<void>;
  saveNow(): Promise<void>;
  requestOwnership(entity: EntityId): Promise<boolean>;
  releaseOwnership(entity: EntityId): Promise<void>;
  sendEntityMessage<T>(entity: EntityId, message: EntityMessageDescriptor<T>, payload: T): void;
  onEntityMessage<T>(
    message: EntityMessageDescriptor<T>,
    handler: (world: World, entity: EntityId, payload: T, fromPlayerId: number) => void,
  ): () => void;
}
interface InventoryView {
  readonly slots: readonly InventorySlot[]; // empty array while offline
  readonly revision: number;
  count(itemId: string): number;
  move(fromSlot: number, toSlot: number, count: number): Promise<void>;
  discard(slot: number, count: number): Promise<void>;
  onChange(listener: (view: InventoryView) => void): () => void;
}
```

Offline, the methods reject with TAE8111 except `inviteLink()` (null) and `onEntityMessage`
(registers; never called).

### 13.2 `game.actions`

```ts
interface GameActions {
  call<Req, Res>(
    action: GameActionDescriptor<Req, Res>,
    request: Req,
    options?: { readonly timeoutMs?: number },
  ): Promise<Res>;
  readonly pending: number;
  onEvent<T>(
    event: GameEventDescriptor<T>,
    handler: (payload: T, serverTick: number) => void,
  ): () => void;
  /** Localizes a Game error through the String Tables: key with params; fallback: engine text for engine keys, else the code. */
  localize(error: GameActionError | GameErrorInfo): string;
  onChange(listener: (actions: GameActions) => void): () => void; // pending count changes
}
```

`GameBase.actions: GameActions`. Engine keys and English fallbacks live in
`packages/engine/src/net/engine_strings.ts` (keys `engine.errors.*`, `engine.inventory.*`,
`engine.net.waitingForPlayers.*`).

### 13.3 Tables

`game.tables.get<Row>(table: DataTableDescriptor<Row>): Promise<ReadonlyMap<string, Row>>` loads the
`dataTable` Asset through the Asset registry, validates every row (`parseRow`), caches per Asset;
problems reject with TAE8118 listing them.

### 13.4 Screens and options

- New connection Screen kind `waitingForPlayers` (default Screen: title, "Waiting for other
  players…", count of ready Players is not shown in M10). `MultiplayerOptions.screens` accepts it.
- `MultiplayerOptions` gains `networkedStrip?: readonly string[]` (Components removed from bound
  remote networked Entities besides the body switch; default none).

### 13.5 Automation (`__toyart.room`, dev and automation builds)

Adds: `inviteLink()`, `changeLevel(level)`, `ownerOf(stableId): number | null`,
`requestOwnership(stableId): Promise<boolean>`, `releaseOwnership(stableId): Promise<void>`,
`inventory(): InventorySlot[]`, `levelFlow()`, `worldId()`, `callAction(tag, payloadBase64)`
(raw, for e2e of Game Actions without generated code).

---

## 14. Template and apps

### 14.1 Template (`templates/content/toyart-game/`)

- `protocol/schema.ts` (Game root) with `protocolVersion = 1`:
  - `struct ItemDef { id: string(64), nameKey: string(128), maxStack: int32 1..999 }`,
    `dataTable("items", …, ItemDef, { key: "id" })` → `content/tables/items.table.json` (one row:
    `marble`).
  - `gameAction(10001, "CollectMarble", { request: { stableId }, result: { itemId, count },
    errors: { notInReach: { code: "TOY1001", key: "game.errors.notInReach" }, gone: { code:
    "TOY1002", key: "game.errors.alreadyCollected" } } })`.
  - `gameAction(10002, "DropMarble", { request: {}, result: { stableId }, errors: { empty: { code:
    "TOY1003", key: "game.errors.noMarbles" } } })`.
  - `entityMessage(10100, "Bump", { x: "float32", z: "float32" })` (push a car or box).
  - `gameEvent(10200, "MarbleCollected", { playerName: string(64), total: int32 })`.
  - `protocol/protocol.lock.json`.
- `client/deno.json` tasks `codegen` and `codegen:check` (§4.2 CLI); generated
  `client/src/generated/game_protocol.g.ts` and `Server/Generated/GameProtocol.g.cs` committed.
- Server: `Program.cs` registers the protocol, the items table, `ItemCatalog` (from the table),
  `CollectMarbleHandler` (Level marble within 1.5 m of the Player Character, not yet removed →
  Edit Layer `remove`, inventory `Add("marble", 1)`, event to all), `DropMarbleHandler` (inventory
  `Remove("marble", 1)` → Edit Layer `place` of `prefab.marble` at the Player Character's feet with
  a new Stable ID), `BumpHandler` (deliver unless the push is longer than 5 m/s).
  `appsettings.json`: `Persistence:Scope = Level`.
- Client: marbles are collected through `CollectMarble` when in a Room (offline: the M07 local
  count); `R` drops a marble (`DropMarble`); the HUD counter shows the inventory's marble count
  when online. Level additions: a `spawnPoint` Entity, two `prefab.toy-box` (dynamic box,
  `networked { delegated, transferable, persist }`), one `prefab.toy-car` (kinematic, `networked {
  delegated }`, a System `game.roamCars` driving it around a loop, skipping `netRemote`). `E` grabs
  the nearest box within 2 m (`requestOwnership`; held 1 m in front), `E` again drops it, `Q`
  throws it (release with velocity 6 m/s forward). String Table keys for the three errors.
- Engine-repo tests: §16.1 rows 1, 2 and 6 use the template's handlers.

### 14.2 Sandbox and demo

- Sandbox: Level document `level.net-yard` (one Chunk): spawn point, two crates (`prefab.net-crate`, dynamic, networked transferable delegated persist), one
  patrol bot (`prefab.net-bot`, kinematic, delegated); a Level portal from the platformer course;
  used by `authority.e2e.ts`.
- Demo: unchanged gameplay; its Behaviors already ignore Entities they do not own only where they
  touch the Player; no networked Entities (single-player continues offline and in a one-Player
  Room).

---

## 15. Errors, logging, metrics

### 15.1 TS (`realtimeErrors` and engine catalogs)

| Code    | Name                   | When                                                                     |
| ------- | ---------------------- | ------------------------------------------------------------------------ |
| TAE8112 | GameActionFailed       | `GameActionResult{ok: false}`; `.gameError` holds code, key, params      |
| TAE8113 | GameActionTimeout      | no result within `timeoutMs`                                             |
| TAE8114 | GamePayloadInvalid     | a payload fails its codec (send or receive)                              |
| TAE8115 | NetworkedEntityMissing | a spawn's Stable ID has no Entity in the World (warning, once per id)    |
| TAE8116 | EditOpFailed           | an Edit Layer op cannot apply (warning, once per op)                     |
| TAE8117 | LevelChangeFailed      | the client could not load a `LevelChange` Level (leaves the Room, error) |
| TAE8118 | DataTableInvalid       | a data table fails to load or a row fails its schema                     |
| TAE8202 | GameProtocolInvalid    | Game codegen: tag range, `message` in a Game schema, bad table key, …    |

### 15.2 Server (`ServerErrors.Realtime`/`Gameplay`/`Persistence`)

| Code    | Name                   | When                                                                              |
| ------- | ---------------------- | --------------------------------------------------------------------------------- |
| TAE8917 | ShuttingDown           | Hello or upgrade during shutdown                                                  |
| TAE8918 | LevelUnreadable        | a Level or Prefab document fails to parse (warning; empty `LevelInfo`)            |
| TAE8919 | UnknownGameTag         | action tag not registered; not in a Room                                          |
| TAE8920 | GamePayloadMalformed   | a payload fails the Game codec                                                    |
| TAE8921 | GameActionRefused      | rate, cooldown, placed-character precondition                                     |
| TAE8922 | GameActionTimeout      | handler not done after `GameActionTimeout`                                        |
| TAE8923 | GameActionFailed       | handler threw; or Room state touched off the Room thread                          |
| TAE8924 | TooManyPendingActions  | more than `MaxPendingActionsPerPlayer`                                            |
| TAE8925 | GameSetupInvalid       | startup validation of §8.2, missing or invalid data table                         |
| TAE8926 | NotTransferable        | ownership request for a non-transferable or unknown Entity                        |
| TAE8927 | OwnershipHeld          | held by another Player                                                            |
| TAE8928 | OwnershipTooFar        | requester too far or unplaced                                                     |
| TAE8929 | OwnershipCooldown      | within `OwnershipCooldown` of the last change                                     |
| TAE8930 | ReleaseNotOwner        | release by a non-Owner                                                            |
| TAE8931 | EntityMessageDropped   | unknown Entity, no connected Owner, or refused (debug)                            |
| TAE8932 | LevelChangeRefused     | not allowed, invalid key, change in progress                                      |
| TAE8933 | InventoryInvalidSlot   |                                                                                   |
| TAE8934 | InventoryNotEnough     |                                                                                   |
| TAE8935 | InventoryFull          |                                                                                   |
| TAE8936 | UnknownItem            |                                                                                   |
| TAE8937 | PersistenceWriteFailed | a batch failed (error; retried once)                                              |
| TAE8938 | PersistenceLoadFailed  | a Game World or Player save failed to load (error; Room runs without persistence) |
| TAE8939 | ShutdownIncomplete     | shutdown budget exceeded (warning, lists what was not written)                    |
| TAE8940 | EditLayerLimit         | `MaxEditOpsPerChunk` reached                                                      |
| TAE8941 | LevelReadyTimeout      | members still loading at the timeout (information)                                |

Engine String Table keys for Game errors raised by the engine: `engine.errors.<camelName>` of the
code's name (`engine.errors.gameActionTimeout`, …) and `engine.inventory.*` (§9).

### 15.3 Metrics

`toyart.gameplay.actions{action,outcome}`, `toyart.gameplay.action.duration`,
`toyart.realtime.ownership{outcome}`, `toyart.realtime.delegations`, `toyart.realtime.entity_messages{outcome}`,
`toyart.realtime.interest.relevant` (histogram per member and Tick), plus §10.6.

### 15.4 Options added (`ToyArt:Realtime`, `ToyArt:Inventory`)

`Realtime`: `InterestRadius` 2, `FarUpdateInterval` 2, `Interest:Enabled` true,
`MaxOwnershipDistance` 4 m, `OwnershipCooldown` 250 ms, `HeldIdleTimeout` 30 s,
`LevelReadyTimeout` 30 s, `LevelChange` `Host` | `AnyPlayer` | `ServerOnly`, `GameActionTimeout`
10 s, `MaxPendingActionsPerPlayer` 8. `Inventory`: `Slots` 24, `DefaultMaxStack` 99. Validated
(TAE8503) like M09's.

---

## 16. Tests and CI (QA-19)

### 16.1 Exit criteria → tests

| # | Exit criterion                                                                                                            | Test                                                                                                                                                                                                                    |
| - | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 | Template schema defines a Game Action; codegen emits TS and C#; handler rejects invalid with a stable code, accepts valid | `packages/protocol/game_codegen_test.ts` (template schema → files equal the committed ones); `server/tests/…/Template/TemplateRuleHandlerTests.cs` (CollectMarble too far → `TOY1001`; in reach → result and inventory) |
| 2 | Inventory add/remove/move/stack through RoomFixture-style tests                                                           | `server/tests/…/Gameplay/InventoryTests.cs` (RoomTestKit; built-in actions and `IInventory`)                                                                                                                            |
| 3 | Two clients request the same box: exactly one granted; the other sees the Owner within 2 Ticks                            | `server/tests/…/Authority/OwnershipTransferTests.cs` (RoomTestKit, same Tick) and `…/Authority/OwnershipRealtimeTests.cs` (two `RealtimeTestClient`s over `EngineApp`)                                                  |
| 4 | NPC simulated by the lowest-RTT client; another takes over within 1 s after a disconnect                                  | `server/tests/…/Authority/DelegatedSimulationTests.cs`                                                                                                                                                                  |
| 5 | Damage to another client's Entity reaches that Owner via the server                                                       | `server/tests/…/Authority/EntityMessageTests.cs`                                                                                                                                                                        |
| 6 | SIGTERM (flush ≤ 10 s) and restart: same position, same inventory, Edit Layer Entity still there                          | `server/tests/…/Persistence/RestartTests.cs` (`EngineApp` stop and start on one database, template handlers); `apps/sandbox/e2e/authority.e2e.ts` restarts the DevHost                                                  |
| 7 | 5 × 5 Chunk world: a client 3 Chunks away receives no updates                                                             | `server/tests/…/Authority/InterestManagementTests.cs`                                                                                                                                                                   |
| 8 | Invite link joins the Room; a server Level change moves all Players after the ready check                                 | `apps/sandbox/e2e/authority.e2e.ts` (two pages); `server/tests/…/Authority/LevelFlowTests.cs`                                                                                                                           |

### 16.2 Other tests

- Protocol: fixtures for every new message (QA-06), lock tests, Game codegen golden files and a
  TS↔C# payload fixture (`schemas/fixtures/protocol/game-payloads.json` from the template schema).
- C#: Level catalog (spawn points, networked entries, Prefab roots, parse failure), spawns (save,
  round robin, code Level), migration fixture `after-0002.sql`, repositories, writer (batch,
  failure, retry), shutdown order, synchronization context (continuation on the Room thread,
  timeout, exception), startup validation, Edit Layer ops, built-in `ChangeLevel` permissions.
- TS: fake realtime server and replication tests for binding, holding, ownership in and out,
  Entity messages (local delivery), edit ops, Level flow, spawn teleport; `SpatialIndex` unit tests
  and an alloc gate for `world.spatialIndex`; `game.actions` and inventory view; invite link
  fragment handling.
- Template: `client/src/game_test.ts` keeps passing offline; `deno task template:smoke` adds
  `deno task codegen:check` in the generated Game.

### 16.3 CI

New e2e shard `authority` (`authority.e2e.ts`; starts the DevHost, so the shard sets up .NET like
`rooms`); `e2e_shards_test.ts` updated. Every job stays ≤ 10 minutes.

---

## 17. Streams, ADRs, doc updates, terms, risks

### 17.1 Streams and file ownership

| Stream | Runs                        | Owns                                                                                                                                                          |
| ------ | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A      | first, main checkout        | `packages/protocol/`, `protocol/`, generated engine code, Game codegen, `RealtimeConnection*.cs` dispatch, every seam of §2, error codes and `docs/errors.md` |
| B1     | after A, worktree           | Room authority files, `World/`, `Content/`, `server/tests/…/Authority/`                                                                                       |
| B2     | after A, worktree           | `Gameplay/Internal/`, `Room.GameActions.cs`, `server/tests/…/Gameplay/`                                                                                       |
| B3     | after A, worktree           | `Persistence/`, `Storage/` additions, `Room.Persistence.cs`, `server/tests/…/Persistence/` (the restart test lands with D2, which owns the template handlers) |
| C1     | after A, worktree           | `packages/net/src/{realtime,replication,game,testing}/`, `packages/world/src/spatial/`                                                                        |
| E      | after A, worktree           | `docs/` (guides, READMEs, CONTEXT, features), package READMEs                                                                                                 |
| D1     | after integration, worktree | `packages/engine/`, `apps/sandbox/`, `.github/workflows/ci.yml`, e2e                                                                                          |
| D2     | after integration, worktree | `templates/`, `tools/template/`, `server/tests/…/Template/`, `server/tests/…/Persistence/RestartTests.cs`                                                     |

Streams record deviations as "Implementation note (<stream>)" in
`docs/architecture/m10-notes/<stream>.md`; the integrator folds them into this document.

### 17.2 New ADRs

0072 (Game protocols as tagged payloads), 0073 (Rule Handlers on the Room thread), 0074
(networked Level Entities, Ownership Transfer, delegated simulation), 0075 (Game World
persistence), 0076 (Interest Management by Chunk rings).

### 17.3 Doc updates

`docs/multiplayer.md` (ownership, delegation, Entity messages, Level flow, invite links,
persistence), new guide `docs/game-protocol.md` (schema, codegen, Rule Handlers, data tables,
inventory), `packages/protocol/README.md`, `packages/net/README.md`, `packages/world/README.md`
(spatial index), `server/src/ToyArtEngine.Server/README.md` (extension points, options, shutdown),
template `README.md`/`AGENTS.md`, `CONTEXT.md` (§17.4), `docs/features.md` statuses, the M10
milestone page, `AGENTS.md` status and map, root `README.md` Status.

### 17.4 New terms (`CONTEXT.md`)

Networked Entity, Delegate (delegated simulation), Held (ownership by request), Entity message,
Game protocol, Game tag, Data table, Server-visible Component, Game World id, Edit op, Player save,
Host (of a Room), Level change (ready check), Invite link.

### 17.5 Risks carried into implementation

- Prefab resolution on the server covers Level entries and Prefab roots only; nested networked
  instances are refused with TAE8918 (documented).
- Two Rooms of one Level share a Game World; concurrent edits of one record: last flush wins.
- The ready check can be held up to 30 s by a slow client; the Game may lower it.
- Kinematic switching of bound bodies must not wake Rapier islands every Tick (C1 checks with the
  physics bench).

---

## 18. Deferred

Open World scope and streaming of Edit Layers and persistent Entities (M13), Edit Layer compaction,
terrain and Kit Piece ops (M12/M13), Interest Management hysteresis and bandwidth budgets (NET-19),
nested networked Prefab instances, `deno task dev --clients N` in generated Games, Save slots and
offline single-player Saves (M16+), server-visible Component writes from Rule Handlers.
