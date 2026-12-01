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

### 2.1 Implementation notes

- Implementation note (B1): new files besides the contract's list: `Rooms/AuthorityLog.cs` (log
  messages), `Rooms/AuthorityGameViews.cs`, `Rooms/RoomEntitiesView.cs`,
  `Rooms/RoomMember.Authority.cs` (per-member state, `InterestScope`), `Rooms/Room.LevelLoading.cs`
  (split from `Room.LevelFlow.cs` to keep files small), `World/LevelDocumentParser.cs`,
  `World/LevelCatalog.cs`, `World/WorldServices.cs` and `Content/ProjectContentReader.cs`.
- Implementation note (B2): `Rooms/Room.GameActions.cs` is about 440 lines, over the ~300-line
  guideline, because it is the only Rooms file B2 owns; the integrator may split the internal
  accessors (host, `SendGameEvent`, `TryStartLevelChange`, `QueueSaveNow`, `SetOwnerByRule`,
  `EditLayers` and the hook declarations) into `Room.GameplayAccess.cs`.
- Implementation note (B3): new files beyond `Room.Persistence.cs`, all owned by B3:
  `Rooms/Room.PersistenceFlush.cs` (dirty tracking, batches, revert), `Rooms/Room.EditLayers.cs`
  (`IEditLayers`, op application, EditOps replication), `Rooms/RoomMember.Persistence.cs`
  (per-member state);
  `Persistence/{PersistenceBatch,PersistenceWriter,RoomShutdown,DatabaseStores,PersistenceBlobs,PlayerDataStore,EditLayerState,PersistenceLog}.cs`;
  `Storage/{WorldEntityRepository,EditOpRepository,PlayerSaveRepository,PersistenceCommitter,PersistedPosition}.cs`.
  Splitting keeps each file near the 300-line rule.
- Implementation note (B3): updated outside B3's folders because the new behaviour changed their
  expectations: `server/tests/.../Storage/MigrationRunnerTests.cs` (tables and versions after 0002)
  and `server/tests/.../GameplayApi/GameplayApiTests.cs` (the default stores are now
  `DatabaseWorldStore`, `DatabasePlayerSaveStore`, `RoomShutdown`).
- Implementation note (C1): `packages/world/src/world_plugin.ts` registers `SpatialIndexResource`
  and `world.spatialIndex` (the contract names the System `world.*`); `packages/world/mod.ts`
  exports them.
- Implementation note (C1): `deno.json` `test:alloc` lists
  `packages/world/src/spatial/spatial_index_alloc_test.ts`; `schemas/engine-catalog.json` is
  regenerated (`deno task catalog`: the new System and Resource).
- Implementation note (C1): two schedule-table tests list the new System:
  `packages/engine/src/create_game_test.ts` (one row number) and
  `apps/sandbox/src/hello_level_test.ts` (one row added, later rows renumbered).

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

### 4.5 Implementation notes

- Implementation note (A): `@toyart/protocol` holds the DSL (`mod.ts`), the shared model
  (`src/model.ts`, `buildModel(schema, "engine" | "game")`), the lock (`src/lock.ts`), the TAE82xx
  catalog (`src/protocol_errors.ts`, moved from `protocol/codegen/codegen_errors.ts`), the shared TS
  record code (`src/ts_records.ts`) and the C# helpers (`src/cs_shared.ts`). The engine-only
  generators (envelopes, JSON codec, `[MessagePackObject]` classes, fixtures) stay in
  `protocol/codegen/` and import them. `protocol/dsl.ts` re-exports `@toyart/protocol`.
- Implementation note (A): `MessageDef` gains `kind: "message"` so a Game schema can be checked for
  messages; every DSL value now has a `kind`.
- Implementation note (A): payload structs are named `<Name>Request`, `<Name>Result`, `<Name>Event`,
  `<Name>Message` with a generated doc; they are owned by their item (need not be exported) and are
  not part of `model.structs`. A server-visible Component `name` must be camelCase; its C# type is
  `<Pascal>ComponentData` and its descriptor `GameProtocol.<Pascal>Component`. Data table names are
  camelCase; the TS descriptor is `<name>Table`, the C# one `<Pascal>Table`; the Asset ID must match
  `table.<kebab-name>`.
- Implementation note (A): tags must be unique across actions, events and Entity messages (message
  ids are a separate space). Game errors: camelCase names, code 1–16, key 1–128 characters.
- Implementation note (A): the lock gains `gameActions`, `gameEvents` and `entityMessages` (tag,
  name, fields); data tables and server Components are not wire items and are not locked. Locks
  written before M10 read as having none. The schema hash covers Game items only when a schema has
  them, so a schema without them keeps its hash.
- Implementation note (A): the Game codegen CLI needs only `--allow-read --allow-write`, so it does
  not run `deno fmt`: `game_protocol.g.ts` starts with `// deno-fmt-ignore-file` and `//
  deno-lint-ignore-file`, and the Game lock is two-space JSON. `GameCodegenResult` gains `stale`
  (the files that differ; in check mode nothing is written). `renderGameProtocol` and
  `buildGameModel` are exported for the engine codegen and tests.
- Implementation note (A): the engine's built-in descriptors: TS in `protocol.g.ts` (exported from
  `@toyart/net`); C# in the generated `server/src/ToyArtEngine.Server/Gameplay/EngineActions.g.cs`
  (`EngineActions : IGameProtocol`, written by the Game C# generator with the engine's enums and
  structs taken from `ToyArtEngine.Protocol`), not in `Protocol.g.cs` (that assembly cannot see the
  Gameplay descriptor types).
- Implementation note (A): `deno task codegen` also writes the test Game protocol
  (`packages/protocol/testdata/test_game_schema.ts` → `testdata/generated/game_protocol.g.ts`,
  `testdata/protocol.lock.json`,
  `server/tests/ToyArtEngine.Server.Tests/Protocol/Generated/TestGameProtocol.g.cs`, namespace
  `ToyArtEngine.Server.Tests.Protocol.Generated`) and `schemas/fixtures/protocol/game-payloads.json`
  (payload cases plus server Component blob cases). When
  `templates/content/toyart-game/protocol/schema.ts` exists it writes
  `client/src/generated/game_protocol.g.ts`, `Server/Generated/GameProtocol.g.cs` (namespace
  `ToyGame.Server.Generated`) and `protocol/protocol.lock.json` there; `codegen:check` checks all of
  them.
- Implementation note (A): the QA-06 fixture sampler rotates int64 fields through their own samples
  so the 64-bit MessagePack forms stay covered as fields are appended.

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

### 5.6 Implementation notes

- Implementation note (A): `RoomCommand` is now a field-less base; Player commands derive from
  `PlayerCommand(Player)`. Records: `GameActionCommand(Player, Client, GameAction)`,
  `EntityMessageCommand(Player, Client, EntityMessage)`, `OwnershipCommand(Player, Client,
  RequestId, NetId, Release)`, `LevelReadyCommand(Player, Client, ChangeId, Level)`,
  `PingCommand(Player, RttMs)`, `PlayerSaveLoadedCommand(Player, WorldId, Save, Failed)`,
  `GameContinuationCommand(Callback, State)`, `LevelLoadedCommand(Level, Reason, Info, WorldId,
  World, WorldLoadFailed, Completion)`, `PersistenceCommittedCommand(BatchId, Succeeded)`,
  `ShutdownCommand(Done)`. `JoinCommand` gains `Save` (the Player save loaded before posting).
- Implementation note (A): Room hooks beyond §5.5: `ApplyPlayerSaveLoaded`,
  `ApplyPersistenceCommitted`, `ApplyShutdown` (B3); `OnMemberLeavingGameplay` (B2). The Room
  applies `PingCommand` by setting `RoomMember.RttMs` before `ApplyPing`. `OnMemberJoinedAuthority`
  runs before `RoomJoined` is sent (its spawn goes into `RoomJoined.spawn`); the gameplay and
  persistence join hooks run after it, so their messages follow `RoomJoined`. `OnMemberDisconnected`
  also runs when a slow consumer is disconnected.
- Implementation note (A): `Room.Level` has a private setter; `Room.WorldId`, `HostPlayerId` and
  `LevelChangeId` exist (private setters) and fill `RoomJoined`. `RoomMember` is `partial` (streams
  add per-member state in their own files) and has `RttMs`, `JoinedAtMs`, `JoinedSave`.
  `ServerEntity` has the §6.1 fields; Player Characters get `IsPlayerCharacter = true`.
- Implementation note (A): Rooms reach the M10 services through `RoomServices(Levels, Worlds, Saves,
  Gameplay, Provider)` (`Rooms/RoomServices.cs`); the DI `RoomManager` constructor takes the
  `IServiceProvider`; the test constructor and `RoomTestKit` take an optional `RoomServices`
  (default `RoomServices.Empty`). `RoomManager.PostToRoom(player, command)` posts any Player
  command.
- Implementation note (A): `RoomSettings` carries every M10 option already parsed
  (`LevelChangePolicy` enum in `Configuration/GameplayOptionsValidation.cs`).
- Implementation note (A): the §15.3 and §10.6 instruments are in
  `Diagnostics/ToyArtMetrics.Gameplay.cs` (`RecordGameAction`, `RecordOwnership`,
  `RecordDelegation`, `RecordEntityMessage`, `RecordInterestRelevant`, `RecordPersistenceBatch`,
  `RecordPersistenceFailure`).
- Implementation note (B1): `World/WorldServices.Add(IServiceCollection)` registers
  `ProjectContentReader` and `LevelCatalog` as `ILevelCatalog` (replacing `CodeLevelCatalog`).
  `AddToyArtEngine` (Hosting, not a B1 file) must call it, before `PersistenceServices.Add` or after
  it (it removes the placeholder). Until then a host keeps every Level a code Level. When it is
  wired, `GameplayApi/GameplayApiTests.cs` must expect `LevelCatalog` instead of `CodeLevelCatalog`.
  _(Resolved in integration, §17.6.)_
- Implementation note (B1): the built-in `ChangeLevel` handler (B2) calls
  `room.TryChangeLevel(player.PlayerId, level, reason, completion)`. It returns null when the change
  started, or the TAE8932 `GameError` (`engine.errors.levelChangeRefused`, parameter `level`) to
  answer. The `Realtime:LevelChange` policy, the key check and "one change at a time" are checked
  there. A requester of 0 means the server. `Room.ChangeLevelAsync(level, reason)` backs
  `IGameRoom.ChangeLevelAsync`: it completes at step 3 (switched) and faults with a TAE8932
  `ToyArtException`.
- Implementation note (B1): more `partial void` seams in B1 files, for B2 and B3 to implement (they
  compile away until then): - `OnGameWorldLoaded(GameWorldData? world, bool failed, long nowMs)`, at
  start and at every switch. - `BeforeLevelSwitchPersistence(long nowMs)`: the final batch of the
  old World, step 3. - `OnMemberLevelStartedGameplay` and `OnMemberLevelStartedPersistence`, after
  each `LevelStart` (B3 sends `EditOps{full}` there). - `ProvideGameRoom(ref IGameRoom?)` and
  `ProvideRoomPlayer(RoomMember, ref IRoomPlayer?)`, so B2 can supply its own views. _(Resolved in
  integration, §17.6.)_
- Implementation note (B1): until B2 supplies views, Entity message handlers get authority's
  fallback views. `AuthorityGameRoom` covers members, Entities, `SendEvent` and Level changes.
  `AuthorityRoomPlayer` covers identity, RTT and the character position. `Edits`, `Tables`,
  `Inventory` and `Data` throw `NotSupportedException`. `RoomEntitiesView` is a complete
  `IRoomEntities`, including `SetOwner` → `Room.SetOwnerByRule`, and B2 can reuse it. _(Resolved in
  integration, §17.6.)_
- Implementation note (B1): internal Room API for B3's Edit Layers: `SpawnNetworked(stableId,
  prefab, position, rotation, settings, blobs, nowMs)`, `DespawnNetworked(stableId)`,
  `SetBlobs(entity, blobsByName)` (names join the Room's table) and `EntityByStableId`.
  `ILevelCatalog.PrefabNetworking(prefab)` is a new default interface method. It returns the merged
  `networked` settings of a Prefab root, or null, so a `place` op knows whether it creates a
  networked Entity. More internal members: `LevelInfo`, `LoadedWorld`, `WorldLoadFailed` (nothing
  may be written for a World that failed), `LevelFlow`, `CurrentTimeMs`, `InfoOf`, `PositionOf`,
  `GameView`, `PlayerView`.
- Implementation note (B1): Player saves for a Level change. The Room starts one load per member off
  the Room thread and posts `PlayerSaveLoadedCommand`. `Room.cs` runs B3's `ApplyPlayerSaveLoaded`
  first, then the authority part (`OnPlayerSaveLoadedAuthority`). That part takes the save only when
  its World is the current one and the member is still waiting for it: it sets
  `RoomMember.JoinedSave` and `SaveLoaded`. A member counts as ready only with both `LevelReady` and
  its save. B3 should not start a second load for these.
- Implementation note (B1): `ProjectContentReader` has the contract's `TryRead(assetId, out string
  json)`. It also has `TryRead(assetId, out ContentDocument)`, which adds a revision
  (`store:<Revision>` or `file:<manifest hash>`). The catalog reads through the `IContentSource`
  interface, so tests use memory.
- Implementation note (B1): the reader tries three sources in order: the document store, then the
  served client's `content/assets.manifest.json` (embedded client or `Client:Directory`), then the
  `Project:ContentRoot` manifest. It always tries all three instead of choosing one by Release or
  Development. Manifest `file` paths that are rooted, or contain `..`, `\` or `:`, are refused.
- Implementation note (B1): reads block the calling thread, sync over the async store. The callers
  are the connection task, the Room's start inside `RoomManager.OpenRoom`, and the Level change load
  task. Never the Room thread.
- Implementation note (B1): the cache is keyed by Level key. Each `Get` reads the Level and every
  Prefab it used again and compares their revisions, so an edited Prefab is noticed. A missing
  Prefab is recorded with revision "", so adding it later also refreshes the cache. TAE8918 is
  logged once per (Level, document, revision, problem).
- Implementation note (B1): Prefab resolution follows Variants (`base`, with the patch entry `root`)
  and a root that is itself an instance (`$prefab`), up to 8 links (TAE8918 beyond). It merges field
  by field, with the entry over the root and the Variant over its base.
- Implementation note (B1): `networked` on a non-root Prefab entry gives a TAE8918 warning and is
  ignored. A missing or unreadable Prefab also gives TAE8918, and the entry then uses only its own
  fields. A bad `simulation` value fails the whole Level (code Level plus TAE8918). Spawn points use
  their entry's own transform.
- Implementation note (B1): a code Level keeps M09 behaviour completely. It has no Game World
  (`WorldId` ""), no Player save is loaded or used, no server spawn happens, and there is no
  Interest Management (everything goes to everyone). Persistence and interest apply only to Levels
  the server reads from a document.
- Implementation note (B1): `RoomManager.OpenRoom` calls `Room.Start(now)`. When the Game World load
  completes synchronously, the networked Entities exist before the Room is ever ticked. Otherwise
  every command (joins included) is queued in order until the start's `LevelLoadedCommand` (with no
  `Completion`) arrives.
- Implementation note (B1): `Create`, `Join` and `QuickJoin` load the Player save on the
  connection's task before the reservation. These methods are synchronous (Stream A's dispatch calls
  them that way), so the load blocks that connection's receive loop. `Join` looks up the Room's
  Level under the lock, releases the lock, loads the save, then reserves. Reading the Level there
  also warms the catalog outside the manager's lock. Suggestion for later: make the dispatch async.
- Implementation note (B1): the Game World is applied when networked Entities are created. Edit ops
  apply in `All` order: `remove` drops an Entity, `place` of a networked Prefab adds one (a
  non-networked Prefab creates nothing on the server), and `modify` sets blobs. After that, a
  persisted state of a `persist` Entity replaces its transform and all its blobs.
- Implementation note (B1): the spawn round-robin cursor is per Room and restarts at each Level
  change. A server placement sets the Level, the transform and `LastAcceptedTimeMs`, and restarts
  the speed check's step. The next owned update is checked normally.
- Implementation note (B1): host. The Player of the creating Account; else the member with the
  earliest `JoinedAtMs` (ties: lowest Player id); 0 when the Room is empty. In single-player mode
  the only Player is the host, so `hostPlayerId` is that Player's id, not 0.

- Implementation note (review): `RoomManager.OpenRoom` (under the manager's lock) only marks the
  Room as starting; `Create` and `QuickJoin` call `Room.Start()` after releasing the lock, so a
  large Game World no longer stalls every connection's Room requests. The start's result always
  arrives as a `LevelLoadedCommand` (a synchronous load posts it at once), so only the tick thread
  changes Room state; the creating connection's own join waits for it like every other command.
- Implementation note (review): `networked: null` on a Level entry or a Prefab Variant root is an
  instance patch that removes the Component: that Entity is not networked, whatever the Prefab root
  says, and the Level stays a document Level. Any other non-object value is still malformed
  (TAE8918). A networked entry with a `parent` still uses its parent-local `transform` as the world
  position (not composed in M10).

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

### 6.6 Implementation notes

- Implementation note (B1): order of checks. Unknown, Player Character or not transferable gives
  TAE8926. Held by another Player gives TAE8927. Unplaced, still loading a Level, or too far gives
  TAE8928. Next comes "already the Owner": granted again with no cooldown, so a delegate can take
  hold of its own Entity at once. Only then the cooldown (TAE8929). A request from a non-member is
  denied with TAE8926, a release with TAE8930. A denial carries the current Owner in
  `ownerPlayerId`.
- Implementation note (B1): release of a delegated Entity. The delegate is chosen now. If that is
  the releaser, it keeps the Entity and gets no assignment message. The release answer's
  `ownerPlayerId` is the Owner afterwards.
- Implementation note (B1): an idle release sends `OwnershipChanged{requestId: 0, reason: idle,
  granted: <still the Owner>, ownerPlayerId: <the Owner afterwards>}` to the former holder.
- Implementation note (B1): a member that leaves gives its Level-bound Entities to Owner 0, and the
  next delegation pass hands them on as `ownerLeft`. A member that drops keeps its delegated
  Entities until this Tick's delegation pass reassigns them (`ownerLeft`). Its server-simulated
  Entities go to Owner 0 at once. Level-bound Entities are never despawned with their Owner.
- Implementation note (B1): `SetOwnerByRule` (behind `IRoomEntities.SetOwner`) clears the hold. The
  new Owner gets `OwnershipChanged{reason: delegated, state}` and the old one gets `revoked`. The
  new Owner must be a member or 0.
- Implementation note (B1): every owner change restarts the speed check's step (`StepTick = null`).
- Implementation note (B1): delegation candidates must also have no pending `LevelStart` and still
  have this Room as their reserved Room.
- Implementation note (B1): `Room.OwnedUpdates.cs` is not on any stream's list. B1 changed three
  lines in it for §6.4: `LastOwnedUpdateMs` is set on every stored state (the idle timer), and the
  Owner's `level` and `prefab` are ignored for Level-bound Entities.
- Implementation note (B1): handlers are resolved from `RoomServices.Provider`. Per-Room scopes
  belong to B2. A malformed payload for a registered tag drops the message (TAE8931, debug). A
  handler that throws is logged as an error and its message dropped.
- Implementation note (B1): a message to an Entity the sender owns is delivered back to the sender
  (metric outcome `local`). Clients normally deliver these locally without sending.

- Implementation note (review): Entity messages are droppable. A sender gets at most
  `Room.MaxEntityMessagesPerTick` (8) per Tick, and a delivery is dropped while the Owner's send
  queue holds `Room.EntityMessageQueueLimit` (16) messages (`IRoomClient.PendingMessages`); both
  drop with TAE8931 and the `dropped` metric, so no member can flood another into a slow-consumer
  disconnect. Payloads decode with `Realtime:MaxMessageDepth` (invariant 3), not a fixed 12.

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

### 7.3 Implementation notes

- Implementation note (B1): `ChunkIndex.Sync(store)` runs once per Tick before Snapshots. It moves,
  adds and removes entries itself, so every write site (owned updates, spawns, Edit ops, despawns)
  keeps the index right without calling it.
- Implementation note (B1): the far tier is Chunk distance ≥ 2 (`Room.FarTierDistance`) for any
  `InterestRadius`. A delayed far Entity whose Owner changed is sent at once with all its pending
  changes. A member's own Entities never leave its baseline through interest.
- Implementation note (B1): `toyart.realtime.interest.relevant` is recorded once per member per Tick
  (0 while unplaced). `SnapshotBuilder.Build` gained an optional `InterestScope`, and
  `EntityUpdate.owner` comes from the per-member `SentOwners` map.
- Implementation note (C1): `SpatialIndex` adds `get(entity)` (a live read-only `SpatialEntry`),
  `has`, `retainWhere(keep)`, `clear()` and `readonly cellSize`. A `cellSize` that is not a positive
  finite number throws a `RangeError` (no catalog code); `set` throws TAE7501 for a position outside
  the Chunk Key range. Equal distances in `near` have no fixed order.
- Implementation note (C1): allocation-free steady state needs positions in a `Float64Array` (a
  fractional number stored into an object field was boxed on every write) and grids keyed by small
  integer coordinates (Map lookups by packed ids above the Smi range boxed the key).
- Implementation note (C1): the System `world.spatialIndex` (postTick, after `physicsWriteback`) is
  registered by the world Plugin with the Resource; it reaches `networked` and `netEntity` by name
  (`SPATIAL_INDEX_COMPONENTS`) and indexes root Entities (no `parent`) with a `transform` inside the
  Chunk Key range. Exports: `SpatialIndex`, `SpatialEntry`, `DEFAULT_SPATIAL_CELL_SIZE_M`,
  `SpatialIndexResource`, `spatialIndexSystem`, `SPATIAL_INDEX_COMPONENTS`.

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

### 8.7 Implementation notes

- Implementation note (A): outside a Room, `GameAction` is answered at once with
  `GameActionResult{ok: false, error: {TAE8919, engine.errors.notInRoom}}`; `RequestOwnership` /
  `ReleaseOwnership` with `OwnershipChanged{granted: false, reason: denied, code: TAE8926 /
  TAE8930}`; `EntityMessage` and `LevelReady` are dropped.
- Implementation note (A): beyond §8.2, the public Gameplay API has `PayloadCodec.Decode(bytes,
  maxDepth)` / `Encode(value)`, `ServerComponentDescriptor.Decode`, the descriptor properties
  (`Tag`, `Name`, `Request`, `Result`, `Payload`, `AssetId`, `KeyField`, `ReadRow`, `KeyOf`,
  `ReadBlob`), `GamePayloadRuntime` (helpers for generated code), `GameError.With`,
  `InventorySlotState.Empty`/`IsEmpty`; `GameActionOutcome` is `IEquatable`. The registration
  extensions' handler type parameters carry `DynamicallyAccessedMembers(PublicConstructors)`.
- Implementation note (A): registrations go into the internal `GameplayRegistry` (a DI singleton).
  `GameActionRegistration.RunAsync` (decode, resolve the handler, run, encode;
  `ConfigureAwait(true)`), `EntityMessageRegistration.Handle` and `DataTableRegistration.ParseRows`
  (errors name `rows[i].field`, duplicate keys refused) are implemented for B2 to call. The default
  `IItemCatalog` is `DefaultItemCatalog` in `Gameplay/GameplayServices.cs`. `EngineGameErrors` holds
  the engine's Game errors with their `engine.*` keys and `ToWire`.
- Implementation note (B2): **DI registration (stream A's `Gameplay/GameplayServices.cs`).** Startup
  validation and data tables are implemented but not registered. `GameplayServices.Add` should add:
  `engine.Services.TryAddSingleton<IContentDocuments, DocumentStoreContent>();`
  `engine.Services.TryAddSingleton<GameTables>();`
  `engine.Services.AddHostedService<GameplayStartupCheck>();` (namespace
  `ToyArtEngine.Server.Gameplay.Internal`). The hosted check fails the host start with TAE8925; if
  the integrator prefers the contract's wording ("in `MapToyArtEngine`"), call
  `GameplayStartup.Validate(registry, content, tables)` there instead (after migrations, so database
  mode can read documents). Until then Rooms read `GameTables` from the provider when registered and
  otherwise use an empty instance whose `Get` throws TAE8925. _(Resolved in integration, §17.6.)_
- Implementation note (B2): **content seam.** No content reader was seeded, so B2 defines the
  internal `IContentDocuments { bool TryRead(string assetId, out string json); }` in
  `Gameplay/Internal/GameTables.cs` with a default `DocumentStoreContent` over `IDocumentStore`
  (step 1 of §5.2 only). B1's `ProjectContentReader` has the same `TryRead` shape: make it implement
  `IContentDocuments` and register it instead of `DocumentStoreContent` (it adds the manifest
  fallback of §5.2 step 2). _(Resolved in integration, §17.6.)_
- Implementation note (B2): **B1 hooks** (declared in `Room.GameActions.cs`, compile away until
  implemented): - `partial void BeginLevelChange(string level, LevelChangeReason reason,
  TaskCompletionSource loaded, ref GameError? refused, ref bool started)`: B1 starts the §11.1 flow
  (refusing a change in progress with `EngineGameErrors.LevelChangeRefused.With("reason",
  "inProgress")`), posts the `LevelLoadedCommand` with `Completion = loaded`, and sets `started`.
  Unimplemented, every permitted change is refused with TAE8932 `reason: unavailable`. B2 checks the
  key pattern (`reason: invalidLevel`) and the `Realtime:LevelChange` permission (`serverOnly`,
  `notHost`) before the hook. - `partial void SetOwnerFromRule(ServerEntity entity, int
  ownerPlayerId, long nowMs, ref bool handled)`: `IRoomEntities.SetOwner` routes here so B1 can send
  `OwnershipChanged` and keep its held state. Unimplemented, the fallback sets `OwnerPlayerId`,
  clears `HeldByPlayerId` and stamps `OwnerChangedTick` / `LastOwnerChangeMs`. - B1's Entity message
  dispatch should build `EntityMessageContext(room.GameRoom, sender view, target)` with the sender
  view from `room.GameplayOf(playerId)!.View`, and run handlers inside `using
  (room.EnterRoomThread())` so the Development Room-thread check accepts them. - After the first
  `LevelStart` of a Level change, B1 calls `room.NotifyLevelStarted()`, which runs the Game's
  `IRoomHooks.OnLevelStartedAsync` once per (Level, `LevelChangeId`). B2 also calls it on every
  join, so a Room's first Level gets it when the first member joins. _(Resolved in integration,
  §17.6.)_
- Implementation note (B2): **B3 hooks.** - `partial void ProvideEditLayers(ref IEditLayers?
  edits)`: B3 returns the Room's `IEditLayers`. Unimplemented, `IGameRoom.Edits` is
  `UnavailableEditLayers` (`Place` throws `InvalidOperationException`, `Remove`/`Modify` return
  false, `All` is empty). - `SaveNow` goes through the internal interface
  `IPlayerSaveRequests.TryQueue(Room, RoomMember, SaveNowTicket)` resolved from the Room's service
  provider (an interface rather than a partial hook so the commit path is testable now). B3
  registers an implementation, queues the member's Player save and the Game World's dirty records on
  the Room thread, returns false when nothing is saved for the Room (`Scope = None`, Game World
  failed to load), and calls `ticket.Complete(savedAtMs)` or `ticket.Fail()` when the writer
  confirms the batch (`PersistenceCommittedCommand`). Without a registration, `SaveNow` answers at
  once with `savedAtMs` = the Tick time and sends no `Saved`. - Player saves read
  `room.GameplayOf(playerId)`: `Inventory.CopySlots()`, `Inventory.Revision`, `Data.Snapshot()` and
  `Data.Revision` (bumped by every change: compare against the last saved revision for the dirty
  flag). The member's `JoinedSave` restores the inventory and data on join. _(Resolved in
  integration, §17.6.)_
- Implementation note (B2): **client strings (D1).** `SaveNow` fails with the new Game error
  `TAE8937` / key `engine.errors.persistenceWriteFailed`; `engine_strings.ts` needs an English
  fallback for it. Engine refusals carry parameters: `reason` (TAE8921: `rate`, `cooldown`,
  `unplaced`; TAE8932: `serverOnly`, `notHost`, `invalidLevel`, `unavailable`), `tag` (TAE8919),
  `limit` (TAE8924), `slot`/`count` (TAE8933–8935).
- Implementation note (B2): checks run in the contract's order: Player not a member of this Room
  (left before the command applied) → TAE8919 `engine.errors.notInRoom`; tag without a handler →
  TAE8919 `unknownAction`; pending ≥ `MaxPendingActionsPerPlayer` → TAE8924; cooldown, then rate →
  TAE8921; unplaced Player Character → TAE8921; payload → TAE8920. Rate and cooldown are per Player
  and per tag. `MaxPerSecond` is a token bucket holding at most `MaxPerSecond` tokens, refilled
  continuously; `MaxPerSecond <= 0` means no rate limit. A refused call starts no cooldown and takes
  no token unless it passed the rate check.
- Implementation note (B2): to tell a malformed payload (TAE8920) from a handler failure (TAE8923)
  without changing A's `GameActionRegistration.RunAsync`, B2 passes it a service provider wrapper
  that records whether the handler was resolved: a `ProtocolMessageException` before the handler was
  resolved is the decode. A cleaner seam later: split `RunAsync` into `Decode` and `Run`.
- Implementation note (B2): a handler's result or error that breaks the wire limits (payload over
  16384 bytes, code over 16 characters, …) is answered TAE8923 and logged; payloads are decoded with
  `PayloadCodec.DefaultMaxDepth` (12).
- Implementation note (B2): built-in actions skip the placed-character check (`ChangeLevel`,
  `SaveNow`, `InventoryMove`, `InventoryDiscard` all set `RequirePlacedCharacter = false`); they use
  the default rate (10/s); `SaveNow` has the 5 s cooldown. Engine tags 100–199 are dispatched before
  Game registrations; a Game cannot register a handler for them (startup validation refuses tags no
  Game protocol defines).
- Implementation note (B2): `toyart.gameplay.actions` gets `outcome` = `ok` or the error code (Game
  code for Game errors); refusals use action name `unknown` when the tag has no handler.
- Implementation note (B2): `SynchronizationContext.Current` is the Room's context while Game code
  runs (handlers, continuations, Room hooks, timeout cancellation), not for the whole Tick: B2 owns
  only its hooks, and A's `Tick` does not set it. B1 code that calls Game code enters it with
  `room.EnterRoomThread()`.
- Implementation note (B2): a continuation posted from another thread goes to the inbox (same Tick
  when posted before the drain finished). A continuation posted on the Room thread is held and moved
  to the inbox at the end of `TickGameplay`, so it runs in the next Tick: a handler that yields in a
  loop cannot keep one Tick's drain busy forever.
- Implementation note (B2): the Room-thread check (TAE8923 as `InvalidOperationException`) is on
  when the provider's `IHostEnvironment` is Development. It guards the mutable views (inventory,
  data, entities, players, `SendEvent`, `ChangeLevelAsync`); immutable ids (`Id`, `PlayerId`, …) are
  not checked. `IGameRoom.ChangeLevelAsync` refusals fault the task with an
  `InvalidOperationException` whose message starts with `TAE8932`.
- Implementation note (B2): `GameActionContext.Aborted` is cancelled at the timeout and when the
  caller leaves the Room (its pending actions are dropped without an answer). There is no Room-close
  hook; a Room closes only when empty, so every pending action was already cancelled.
- Implementation note (B2): handlers resolve from one DI scope per Room while it has members; the
  scope is disposed when the last member leaves and a new one is created for the next member.
- Implementation note (B2): besides the contract's list, startup validation refuses two Entity
  message handlers for one tag, an Entity message handler for a tag no protocol defines as an
  `entityMessage`, a handler whose tag is defined with another kind, and a table registered twice.
  Problems are listed one per line in the TAE8925 text.
- Implementation note (B2): `IGameTables.Get` of a table that was not registered or not loaded
  throws TAE8925 (`ToyArtException`) at call time.

- Implementation note (review): handlers resolve from one DI scope for the Room's whole life (an
  emptied Room that is joined again keeps it); the closed Room's last Tick disposes it. This
  supersedes the B2 note above and matches "one scope per Room".
- Implementation note (review): a handler that returns `default(GameActionOutcome<T>)` (not ok, no
  error) answers TAE8923 (`EngineGameErrors.Failed`). Game Action payloads decode with
  `Realtime:MaxMessageDepth`. `IGameRoom.Edits` checks the Room thread like the other context APIs
  (TAE8923 in Development).
- Implementation note (review): `OnLevelStartedAsync` runs once per Level activation (the Room's
  first Level, then each switch): on a join only while no Level change runs, else after the first
  `LevelStart` of the change. A join after a finished change does not run it again.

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

### 9.1 Implementation notes

- Implementation note (B2): `Add` of an unknown item or a count ≤ 0 changes nothing and reports the
  whole count as `Overflow` (unknown) or zeros (count ≤ 0). `Remove` takes from the last stacks
  first. `RemoveAt` with a count ≤ 0 or above the stack → TAE8934.
- Implementation note (B2): `Move` rules: same slot or out of range → TAE8933; empty source or count
  above the stack → TAE8934; empty target → move or split; same item → stack as many as fit (a
  partial stack is a success; a full target → TAE8935); different item → swap when the whole stack
  moves, else TAE8935 (a split has nowhere to go).
- Implementation note (B2): `InventoryChanged` goes to a connected member at the end of
  `TickGameplay` when its revision moved since the last send (so a member that was disconnected gets
  the change after it resumes), and the whole inventory right after `RoomJoined`.
- Implementation note (B2): without an `IItemCatalog` in the Room's provider (tests with
  `RoomServices.Empty`), Rooms use `DefaultItemCatalog` with `Inventory:DefaultMaxStack`.

- Implementation note (review): the engine never answers TAE8936. `Add` of an unknown item reports
  the count as `Overflow` and no built-in action adds items; `EngineGameErrors.UnknownItem` is there
  for Rule Handlers to return when `IItemCatalog.Exists` is false. The `Add` line above is read
  that way.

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

### 10.8 Implementation notes

- Implementation note (A): internal seams `ILevelCatalog`/`LevelInfo`/`CodeLevelCatalog` in
  `World/LevelInfo.cs`; `IWorldStore`, `IPlayerSaveStore`, `GameWorldData`, `PersistedEntity`,
  `PlayerSave` (absolute positions in metres) and `IRoomShutdown` with empty implementations in
  `Persistence/PersistenceStores.cs`, registered by `PersistenceServices.Add` with `TryAdd` (B1/B3
  replace them). The realtime shutdown calls `hub.BeginShutdown()`, then
  `IRoomShutdown.ShutdownAsync(Persistence:ShutdownTimeout)`, then the M09 disconnects.
- Implementation note (A): while shutting down, a new connection is refused at once and a `Hello` is
  refused (`Refused{shuttingDown}`, TAE8917, close 1001).
- Implementation note (B3): `0002_persistence.sql` is the §10.2 DDL verbatim plus a two-line header
  comment; pinned in `MigrationHashes`. `Fixtures/Database/after-0002.sql` = `after-0001.sql` plus
  the three tables and one row of each kind (place, modify, remove ops; one Entity state; one Player
  save).
- Implementation note (B3): blob formats (`PersistenceBlobs`): Component blobs and Game data are
  `[[name, bytes], …]` sorted by name; the inventory is `[[itemId, count], …]` with **one entry per
  slot** (empty slots `["", 0]`), so slot positions survive. Decoding failures are TAE8938.
- Implementation note (B3): stored chunks use `ChunkKey` (64 m, WLD-08) whatever `ChunkSizeMeters`
  is; positions are converted through absolute metres (`PersistedPosition`). A Player save's Chunk
  is the Chunk of its position.
- Implementation note (B3): writes are upserts. `edit_ops` uses `ON CONFLICT (world_id, chunk_x,
  chunk_z, seq) DO UPDATE`: two Rooms of one Level append the same seq numbers to one Game World,
  and per record the last flush wins (ADR 0075's accepted risk; a later compaction or per-World
  sequencer should fix it). `author_account_id` is always NULL (`IEditLayers` has no author).
- Implementation note (B3): a Player save of an Account that no longer exists (a removed guest) is
  skipped (`INSERT … SELECT … WHERE EXISTS (accounts)`) instead of failing the whole batch on the
  foreign key and retrying it forever.
- Implementation note (B3): an Edit `remove` op also deletes the Entity's `world_entities` row
  (`PersistenceBatch.RemovedEntities`).
- Implementation note (B3): the repositories' write methods are static and take the writer's
  `SqliteTransaction`; `PersistenceCommitter` (Storage) runs one batch in one transaction behind the
  `IPersistenceCommitter` seam (tests fake it). The repositories are registered by
  `PersistenceServices`, not `StorageServices`.
- Implementation note (B3): `IPersistenceWriter.TryEnqueue(batch)` is the Room's seam, resolved
  lazily from `RoomServices.Provider` (`RoomServices` has no writer field; tests register a fake). A
  refused batch (queue full or writer stopped) keeps its records dirty (logged TAE8937, warning).
- Implementation note (B3): "re-queues the batch once" is an immediate second attempt in the write
  loop (same order guarantees, no re-queue behind later batches). Each failed attempt logs TAE8937
  and counts `toyart.persistence.failures`. After two failures the Room hears `Succeeded: false` and
  puts the records back (dirty again unless a later batch queued them already).
- Implementation note (B3): `PersistenceBatch.Committed` is a callback `(batchId, succeeded)`; the
  Room's callback posts `PersistenceCommittedCommand`. Dirty tracking: a record is dirty when it
  changed in a later Tick than the one it was last queued in (Entities: max of
  `TransformChangedTick` and blob `ChangedTick`; Player saves: a fingerprint of the Player
  Character's `TransformChangedTick`, the inventory revision and the `IPlayerData` version).
- Implementation note (B3): **Game World load fallback.** `Room.AttachGameWorld(worldId, world,
  loadFailed)` is the entry the Level flow (B1) calls once the Level's networked Entities exist
  (Room open and §11.1 `ApplyLevelLoaded`; before the first Tick is fine). When nothing attached a
  World for the current Level, the Room starts the load itself in `TickPersistence` (`Task.Run` on
  `IWorldStore`, polled each Tick — the Room thread never waits) and attaches it when done. While
  the World loads, `EditOps{full}` is deferred and `IEditLayers` changes throw
  `InvalidOperationException`. With B1 attaching before the first Tick the fallback never runs.
  _(Resolved in integration, §17.6.)_
- Implementation note (B3): B1 should call `room.FlushPersistence()` before switching Level (the old
  World's dirty records), then `AttachGameWorld` for the new one. `room.LoadPlayerSave(member)`
  starts a Player save load for a Level change; `RoomMember.SaveLoading` is true until the
  `PlayerSaveLoadedCommand` is applied (B1 waits on it before applying `LevelReady`). _(Resolved in
  integration, §17.6.)_
- Implementation note (B3): **needed from A/B1:** nothing loads the Player save into
  `JoinCommand.Save` yet. `RoomManager.Reserve` (B1) or the connection dispatch (A) must load
  `IPlayerSaveStore.LoadAsync(accountId, worldId)` before posting the join (world id = the Level key
  when `Persistence:Scope = Level`, "" otherwise); B3's join hook restores `IPlayerData` and the
  saved inventory from `JoinedSave`, B1's spawn reads its transform. Without it a rejoin starts
  unplaced (the `ARestartKeepsTheSpawnTheInventoryAndThePlacedEntity` test checks this after
  integration). _(Resolved in integration, §17.6.)_
- Implementation note (B3): **needed from B1:** `RoomManager.Leave` closes a solo Room at once (no
  other Account ever joined) without the Room applying the leave, so `OnMemberLeaving*` never runs
  and the leaving Player's save is not written (every single-player Room is solo). Fix: post the
  `LeaveCommand` and let the Room close itself on its next Tick (or post a final command before
  `MarkClosed`). Grace-window expiry and the empty-Room timeout are fine: the Room flushes every
  dirty record in the Tick its last member leaves. _(Resolved in integration, §17.6.)_
- Implementation note (B3): partial hooks for other streams (declared in B3 files, no implementation
  in B3): `ReadSaveInventory(member, ref slots, ref revision)` (B2: the inventory for the Player
  save; without it the save keeps the inventory it was loaded with, `RoomMember.SavedInventory`),
  `SpawnEditLayerEntity(op, ref spawned)` (B1: a place op whose Prefab root is networked creates the
  `ServerEntity`, Net Id, Chunk index) and `DespawnEditLayerEntity(entity, ref handled)` (B1: a
  remove op despawns a networked Entity; without it the Entity just leaves the store). _(Resolved in
  integration, §17.6.)_
- Implementation note (B3): for B2: `IGameRoom.Edits` returns `room.EditLayers`; `IRoomPlayer.Data`
  returns `member.PlayerData` (`PlayerDataStore`, keys ≤ 64 characters, ≤ 256 entries); `SaveNow`
  awaits `room.SaveNowAsync(member)` (true once committed) and then sends `Saved`. B2's
  `OnMemberJoinedGameplay` restores the inventory from `member.JoinedSave.Inventory`. _(Resolved in
  integration, §17.6.)_
- Implementation note (B3): persisted states replace the Level transform (`Transform`,
  `TransformChangedTick`) and blobs of networked Entities with `Persist`; `ChunkKeyId`, the step
  origin and the Chunk index are left to B1, which must re-index Entities whose transform changed at
  attach.
- Implementation note (B3): a Player save is written only for a placed Player Character (the table's
  transform columns are NOT NULL), and only when dirty, except at shutdown (`ShutdownCommand` saves
  every placed member) and on `SaveNow`. A join records the join-time state as saved, so a Player
  who never moves writes nothing.
- Implementation note (B3): a World whose load failed keeps `WorldId` (the Level key) but is not
  writable: no batch, no Player save, `SaveNowAsync` answers false. `Scope = None` gives `WorldId`
  "". `IRoomPlayer`-facing `WorldId` is therefore "" only with `Scope = None`.
- Implementation note (B3): a Stable ID is known (for `Remove`/`Modify`, and refused by `Place` with
  `InvalidOperationException`) when a networked `ServerEntity` has it or a place op placed it and no
  remove op followed. Non-networked Level Entities are unknown to the server (B1's `LevelInfo` lists
  only networked ones), so `Remove`/`Modify` of them return false. A given Stable ID must match
  `ENTRY_ID_PATTERN` (`ArgumentException`); generated ones are `e-` + 16 base32 characters.
- Implementation note (B3): the Chunk of a remove/modify op is the Entity's current Chunk
  (networked), else the Chunk of its place op, else the origin Chunk for an unplaced networked
  Entity.
- Implementation note (B3): live ops are sent at once when made (one `EditOps{full: false}` per op)
  to members that have the full list; a member without a connection is marked unsynced and gets the
  full list again on the first Tick it has one (resume). Ops reference Component ids of the Room's
  name table, declared on demand; the new names reach clients in the Tick's Snapshot, which follows
  the `EditOps` (C1: apply blobs by id once the name is known).
- Implementation note (B3): a full list with no ops is still sent (one `EditOps{full: true, ops:
  []}`), so a client always learns the Game World id and can clear ops of a previous Room.
- Implementation note (B3): TAE8940 is a thrown `ToyArtException` (logged as a warning with the Room
  and Chunk); a Rule Handler may catch it.
- Implementation note (B3): the writer's hosted service is registered in `RealtimeServices.Add`
  **before** `RealtimeShutdown`, so the host (stopping hosted services in reverse order) stops it
  after the Rooms queued their final batches; its own `StopAsync` only drains what is left.
  `HostOptions.ShutdownTimeout` is raised to `Persistence:ShutdownTimeout + 5 s`
  (`RealtimeServices.HostShutdownMargin`).
- Implementation note (B3): `RoomShutdown` posts a `ShutdownCommand` to every open Room, waits for
  all of them, then drains the writer, both within `Persistence:ShutdownTimeout`; past it, one
  TAE8939 warning lists the Rooms that did not queue a final batch and the batches not written.
- Implementation note (B3): the Room sends `Disconnect{serverShutdown}` through
  `IRoomClient.Disconnect`, which closes the connection (1001) right after the message, i.e. before
  the writer drained (the data is already queued; contract step 4 "close" happens per connection at
  step 2). Connections not in a Room get it from the hub afterwards as in M09. The Room then marks
  itself closed and stops ticking.

- Implementation note (review): every op of one Stable ID is filed under one Chunk, the Chunk of
  its first op in the Game World (`EditLayerState.TryGetHomeChunk`), wherever the Entity moved
  since. Sequences are per Chunk, so this replays an Entity's ops in the order they were made (a
  placed Entity carried to another Chunk and removed stays removed after a reload). An op's Chunk is
  therefore not always the Chunk of the Entity's position.
- Implementation note (review): the leave hooks run authority, gameplay, persistence, then drop the
  member's gameplay state, so a departure save (leave, grace end, solo-Room drain, replacement)
  carries the live inventory, not the one loaded at join.
- Implementation note (review): a failed Player save load (join or Level change) is not "no save":
  the member gets `SaveLoadFailed`, plays on with an empty inventory and data, and its save is never
  written in that Game World (`SaveNow` answers false), so the stored save survives.
- Implementation note (review): a join of an Account continues from the newer state when there is
  one: the live state of a same-Account member it replaces, a departure save of this Game World the
  writer has not committed (or committed after the join's database read began, tracked by
  `Room.SaveClock`), or a failed departure save; that state is then written again. A join that
  loaded the save of a Game World the Room left meanwhile drops it and loads the current World's
  save (its inventory and data; the character keeps the spawn-point placement).
- Implementation note (review): a failed batch of a Game World the Room left is enqueued whole once
  more, and failed saves of departed Players carry their World across a Level change, so they are
  written with a later batch.
- Implementation note (review): the committer applies a batch's removals before its upserts: an
  Entity removed and placed again with the same Stable ID within one flush keeps its new state.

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

### 11.4 Implementation notes

- Implementation note (B1): phases are `Idle`, `Loading`, `Waiting` and `Started`. A new change is
  refused while one is loading or waiting. Once play has started (late members may still be loading)
  a new change is allowed. `LevelChangeId` returns to 0 when every member has started.
- Implementation note (B1): members in their grace window do not hold up the ready check. A member
  that resumes during a change gets the `LevelChange` again.
- Implementation note (B1): at a switch, Player Characters are unplaced (transform cleared), not
  removed, so each keeps its Net Id. Networked Entities are removed. For every member the switch
  resets `Synced` (owned updates for the old Level are dropped), its save and its baseline.
- Implementation note (B1): a member joining during a change gets `RoomJoined{levelChangeId}`
  without a spawn. It follows step 4 like everyone else, and its save of the new World loads first.
- Implementation note (B1): when a Room closes during a load, the `ChangeLevelAsync` task stays
  pending. Nothing waits on it after the Room closed.
- Implementation note (D1): the Level flow lives in `packages/engine/src/net/room_level_flow.ts`.
  Room Level keys resolve to code Levels of `createGame({ levels })` whose `levelKeyOf(id ?? name)`
  or record key matches, else to the key itself when it is an Asset ID. A `LevelChange` loads with
  a 0.35 s fade (`LEVEL_CHANGE_FADE_S`, TUNED, the portal default); `RoomJoined` during a change and
  `RoomJoined` for another Level load with a cut. A Level that cannot be resolved or loaded during
  a change logs TAE8117 and leaves the Room; for a plain `RoomJoined` of an unknown Level it only
  warns (M09: the Player Character is not placed). `LevelReady` is sent only while the client's
  flow is still "loading" for that change id.
- Implementation note (D1): the `waitingForPlayers` Screen shows while connected, in a Room, and
  the client's flow is "loading" or "waiting" (`ConnectionState.levelChanging`); a drop during a
  change shows `reconnecting` instead. `RealtimeGameRoom` gained `setExtras` and `changed()` for
  the glue.
- Implementation note (D1): invite fragment removal is a `joinCodeUsed` callback of
  `RealtimeGameRoom` (browser glue: `removeJoinFromPageFragment`), called only for the fragment's
  own code, after the join succeeded or failed with `notFound`; a full Room keeps `join=`. Headless
  Games have no page location, so their `inviteLink()` is null. Guest sign-in without a Session was
  already the M09 start-up (`begin()` signs in a guest after `/healthz`), so it needed no change.

- Implementation note (review): a change to the Game World the Room runs (a restart) reads nothing
  from the database: it keeps the in-memory Edit Layers, persisted states and unsaved records, and
  each member keeps its live inventory and data (its live position is its save), because the final
  batch is newer than the database until committed. A change to another Game World starts its load
  once no batch the Room queued for that World is in flight (at most `LevelReadyTimeout`).
- Implementation note (review): a member that drops after `LevelReady` is not started while it has
  no connection; it gets `LevelStart`, its inventory and `EditOps{full}` when it resumes (or by the
  normal ready check after the resent `LevelChange`).
- Implementation note (review): the client treats a `LevelChange` for the change it already
  reported ready (`LevelReady` sent, no `LevelStart` yet) as a resend when the loaded Level is that
  change's Level: it sends `LevelReady` again and does not request the Level. A reload there would
  run its fade after the `LevelStart` spawn and `EditOps{full}` the server may already send (it
  counts the member as ready) and wipe them. A resend while that change's load still runs waits for
  the load. A `LevelChange` with a new change id always loads, even for the loaded Level.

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

### 12.4 Implementation notes

- Implementation note (A): `DataTableDescriptor.parseRow` takes `@toyart/core`'s
  `ValidationProblem[]` (the contract's `DocumentProblem` does not exist).
- Implementation note (A): besides the contract's descriptor types `@toyart/net` exports
  `payloadCodec`, `defineGameAction`, `defineGameEvent`, `defineEntityMessage`, `defineDataTable`,
  `encodePayload`, `decodePayload`, `gameErrorInfoOf` and the namespace `protocolRuntime` (helpers
  for generated code only, incl. `parseRow`).
- Implementation note (A): `Ping.rttMs` is sent now (`pingRttMs` in `heartbeat.ts`). The other
  `RealtimeClient` additions are placeholders that throw or reject with a plain "not implemented"
  error (`realtime/m10_stubs.ts`), also in the replication tests' `FakeRealtimeClient`; stream C1
  replaces them.
- Implementation note (A): `networked` and `editPlaced` are registered by a new Plugin
  `netSchemaPlugin` ("netSchema", no Systems), which `collectPlugins` in `packages/engine` adds
  after the world Plugin in every Game (so the headless catalog and JSON Schemas list them).
  `netRemote` is version 2 with `restoreKind` (string, default "", identity migration from 1).
  `ownershipOf` is implemented (netEntity + netRemote → "remote", netEntity → "local", else "none").
  `ReplicationOptions.networkedStrip` exists (typed only; C1 reads it).
- Implementation note (C1): the M10 client part lives in `realtime/realtime_gameplay.ts`
  (`RealtimeGameplay`), which the real client and the replication tests' `FakeRealtimeClient` both
  delegate to; every received message goes through `RealtimeGameplay.handle` before the `on`
  handlers. Stream A's placeholder `realtime/m10_stubs.ts` is deleted.
- Implementation note (C1): `RealtimeClient` gains three members beyond §12.2 (in stream A's
  `realtime_types.ts`): `ownsNetId(netId)` (owned by the server's messages: every `OwnershipChanged`
  sets it to `ownerPlayerId === me`, Snapshot spawns and `EntityUpdate.owner` too, despawns clear
  it), `levelFlow: RealtimeLevelFlow` (`{ phase: "idle" | "loading" | "waiting", changeId, level }`:
  `LevelChange` or a `RoomJoined` with a `levelChangeId` → loading, `sendLevelReady` → waiting,
  `LevelStart` → idle) and `sendLevelReady(changeId, level)` (TAE8111 when not connected).
  `LevelChange` and `LevelStart` reach the engine through `on(...)` as before.
- Implementation note (C1): `JoinedRoom` gains `worldId` and `hostPlayerId` (from `RoomJoined`; a
  resume keeps the previous values). `LevelChange` sets `room.info.level` to the new Level and
  `LevelStart` sets `room.info.level` and `room.worldId` (the client replaces the frozen object).
- Implementation note (C1): the request ids of Room requests, Game Actions and ownership requests
  come from one `RequestCounter` (`room_requests.ts`). `RoomRequestKind` gains `requestOwnership`,
  `releaseOwnership` and `callAction` (named in TAE8104/TAE8111 details).
- Implementation note (C1): `callAction` needs the status "connected", not a Room (outside a Room
  the server answers TAE8919). Encoding the request can fail with TAE8114 (nothing is sent). A
  result for an unknown `requestId` (late, after a timeout) is ignored with a debug log.
  `DEFAULT_GAME_ACTION_TIMEOUT_MS` (15 000) is exported. There is no pending-change event on the
  client: `game.actions.onChange` (D1) can track its own calls.
- Implementation note (C1): ownership requests time out after the Room request timeout (10 s) with
  TAE8104 `timeout`, and reject with TAE8104 `connectionLost` / TAE8111 like Room requests.
- Implementation note (C1): local Entity message delivery (§12.3) happens in the client:
  `sendEntityMessage` to a Net Id the client owns emits an `EntityMessageDelivery` to its `on`
  handlers at once (`fromPlayerId` = this Player, `serverTick` = the last Snapshot's) and sends
  nothing; the `net` Plugin queues it, so handlers run in the next `net.receive`. The payload is
  encoded first either way (TAE8114).
- Implementation note (C1): a `GameEvent` whose payload does not decode is logged as an error and
  skipped for that handler; handler exceptions are logged.
- Implementation note (C1): `ReplicationState.owned` is now a Map of every owned record (the Player
  Character's is `state.character`, the others are sent in turn from `state.ownedOthers`);
  `replicationOf` moved to `replication/replication_view.ts` and `ReplicatedEntityInfo` gains
  `stableId` (useful for `__toyart.room.ownerOf(stableId)`). New exports: `onEntityMessage(world,
  descriptor, handler)` (the engine's `game.room.onEntityMessage` can wrap it; without the `net`
  Plugin it registers nothing) and `MAX_OWNED_PER_UPDATE` (32).
- Implementation note (C1): more than 32 owned Entities: the Player Character goes first in every
  OwnedUpdate, the others in turn from a cursor. Each further entity reserves 960 bytes
  (MessagePack; 1920 JSON) of the message budget besides its blobs.
- Implementation note (C1): the body switch makes `dynamic` **and** `kinematicVelocity` bodies
  `kinematicPosition` (`restoreKind` keeps the old kind); `kinematicPosition` and `fixed` stay.
  `networkedStrip` Components are removed whenever an Entity is made remote (held or bound) and are
  not restored when ownership arrives.
- Implementation note (C1): holding covers every Entity with `networked` and neither `netEntity` nor
  `netRemote` while the client is in a Room (children included). When another Room follows
  (`RoomJoined`), bound Entities are unbound but stay held; only leaving the Rooms (no Room)
  restores every networked Entity's body kind and removes `netRemote`/`netEntity`.
- Implementation note (C1): assumptions about the server's Snapshots (for B1 to confirm): owned
  non-character Entities appear in their Owner's Snapshot (`EntitySpawn.ownerPlayerId` = the Owner);
  the Owner ignores their updates except `owner`; an `EntityUpdate.owner` naming this Player is
  ignored (the `OwnershipChanged` with the state arrives too); a spawn naming this Player as Owner
  binds the Entity as owned at the spawn's state; an `OwnershipChanged` that arrives before the
  spawn naming the Stable ID waits for it; a despawn of an owned networked Entity drops its owned
  record (its Entity is held again). The Player Character keeps `RoomJoined.playerNetId` across
  Level changes (`LevelStart` carries none).
- Implementation note (C1): when ownership arrives the Entity is teleported with `applyCorrection`
  (the engine's physics teleport keeps the velocity), then `rigidBody.velocity` is set from the
  state when the restored kind is `dynamic`, and the replicated Component blobs of the state are
  written. The first update carries `teleport: true`. When ownership leaves, the remote record
  starts with one interpolation state at the Entity's current pose (at `netTime.renderTimeMs`).
- Implementation note (C1): a Correction for any owned Entity replaces a pending one (one pending
  Correction per World, as in M09).
- Implementation note (C1): spawn teleport: the Player Character is teleported to `RoomJoined.spawn`
  / `LevelStart.spawn` in `net.receive` once it exists (registration first, so a Level that is still
  loading is waited for), and the position reference of the teleport hint is set to the spawn: the
  first update carries no teleport hint.
- Implementation note (C1): Level flow in replication: `LevelChange` stops owned updates at once
  (the client callback sets the pause), drops the owned networked records, pending grants and
  pending Edit ops; `LevelStart` resumes in `net.receive` after its spawn is applied and resends the
  Player Character's Level, Prefab and blobs (the server despawned it).
- Implementation note (C1): Edit ops wait (queued) until `currentLevel(world)` equals the Room's
  Level; a message whose `worldId` is not `room.worldId` is dropped (debug log). A `place` of a
  Stable ID that already exists is skipped, except in a `full` message, where an Entity an earlier
  op placed keeps living and takes the op's pose and blobs (despawning and spawning the same `uid`
  in one flush trips TAE1009). Blobs of ops decode for any registered Component in the Room's name
  table. `remove`/`modify` of an unknown Stable ID, blobs that do not decode, and `terrain` /
  `kitPiece` ops warn TAE8116 once per op (world, Chunk, seq). Ops are not re-applied after a local
  Level reload without a new `EditOps`.
- Implementation note (review): `place` ops are collected over every `EditOps` message applied in
  one `net.receive` and spawned after the last one (spawns inside the phase are invisible to
  `stableIds` until the flush). A `remove` of a Stable ID placed earlier in the same call drops
  the place, a `modify` merges its blobs into the place's patch, a second `place` is skipped, and
  a `full` message also replaces the places collected from earlier messages. So a full replay of
  the append-only Edit Layer (`[place X, ..., remove X]`, sent to late joiners, on `LevelStart` and
  on resume) leaves no ghost Entity. A `place` of a Stable ID whose live Entity a `remove` of the
  same call despawned warns TAE8116 and is skipped (its `uid` stays taken until the flush).
- Implementation note (review): `RoomJoined.spawn` and `LevelStart.spawn` wait while
  `currentLevel(world)` is not the Room's Level, so a join into a Room on another Level places the
  Player Character of that Level (the old Level's one is not moved).
- Implementation note (review): whether a networked Entity is remote, and the body kind to
  restore, live in `ReplicationState.remoteKinds` (by Entity id), not in the presence of
  `netRemote`, which lags behind queued changes inside `net.receive`. A grant and a revoke of the
  same Entity applied in one Tick, in either order, leave the state of the last one.
- Implementation note (review): Holding applies only while `currentLevel(world)` is the Room's
  Level. In a Level the Room does not play (a code Level reached through a Level portal), held
  Entities that no remote record binds simulate locally again (`netRemote` goes, the kind comes
  back), and new networked Entities are not held; the old Level of a Level change (between
  `LevelChange` and `LevelStart`) is left as it is.
- Implementation note (review): when ownership arrives with a non-zero velocity on a `dynamic`
  body, `rigidBody.startAsleep` is cleared: the kind change rebuilds the physics body, which reads
  `startAsleep` at creation, so a thrown prop keeps moving on its new Owner.
- Implementation note (review): the editor despawns only real Remote Copies (`netRemote` with no
  `uid` or no `networked`) when Edit Mode or a Test Run begins. A held or bound networked Level or
  Edit Layer Entity stays in the Edit State and becomes local again through the new export
  `makeNetworkedLocal(world, entity)` of `@toyart/net`: the body kind of `netRemote.restoreKind`
  comes back, `netRemote` and `netEntity` go, and a remote record bound to it is unbound, so
  replication holds and binds it again at its next Tick (in the Test Run). Without the `net`
  Plugin only the Components change.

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

### 13.6 Implementation notes

- Implementation note (A): `GameRoom extends GameRoomExtras` (`net/room_extras.ts`, with
  `InventoryView` and `LevelFlowState`); `game.actions` / `game.tables` types and their pre-wiring
  implementations are in `net/game_actions.ts`. `RealtimeGameRoom` answers the M10 members like
  offline (TAE8111) until D1 wires them; `game.tables.get` rejects with TAE8118 until the Asset
  loader is wired (offline included). These and
  `packages/engine/src/{game.ts,game_handle.ts,mod.ts,resolve_options.ts}` edits are seams for D1.
- Implementation note (A): connection Screen kind `waitingForPlayers` has engine content (title
  `engine.net.waitingForPlayers.title`, body `engine.net.waitingForPlayers.body`, no buttons); the
  two strings were added to `packages/ui/strings/{en,de}.strings.json`.
- Implementation note (A): small test updates outside stream A's files, required by the new fields
  and the new Plugin: `packages/engine/src/create_game_test.ts` (Plugin list),
  `packages/world/src/entities/builtin_flags_test.ts` (two rows), the net replication tests
  (`netRemote` data), `packages/editor/src/session/remote_copies_edit_test.ts` and
  `tools/server/realtime_smoke_test.ts` (new required message fields). The template's
  `client/deno.json` gained the managed `@toyart/protocol` entry (Client Sync writes it in Games).
- Implementation note (C1): `game.room.levelFlow` can read `client.levelFlow`; the engine calls
  `client.sendLevelReady` after loading the Level of a `LevelChange`; `game.room.worldId` /
  `hostPlayerId` can read `client.room`; `game.room.onEntityMessage` can call
  `onEntityMessage(world, ...)`; `game.room.requestOwnership(entity)` maps the Entity to its
  `netEntity.netId`; `ReplicationOptions.networkedStrip` is read by the `net` Plugin.
- Implementation note (D1): the `dataTable` Asset kind needed changes outside D1's folders, because
  Asset types and ID prefixes are fixed lists: `packages/core/src/ecs/schema.ts` (`AssetTypeName`
  gains `"dataTable"`), `packages/core/src/ecs/{string_formats,json_schema}.ts` and
  `packages/assets/src/asset_id.ts` (prefix `table`, extension `.table.json`, the Asset ID
  pattern), `packages/assets/src/registry/document_loader.ts` (`dataTable` is a document type) and
  `packages/editor/src/assets_panel/{asset_list.ts,asset_row.tsx}` (group order and glyph "TB").
  `deno task codegen` regenerated `schemas/asset-manifest.schema.json`,
  `schemas/asset-sidecar.schema.json` and `schemas/engine-catalog.json`. `tools/assets` needed no
  change: the importer picks up every registered document format with an `assetType`. Two list
  tests follow: `packages/assets/src/registry/asset_registry_test.ts` (loaders) and
  `packages/engine/src/catalog/engine_catalog_test.ts` (formats, the `table` prefix).
- Implementation note (D1): the table document format is `table` v1 (`packages/engine/src/net/
  table_format.ts`, exported as `tableFormat` with `TableDocument`), registered by the engine
  Plugin: `{ type: "table", formatVersion: 1, id: "table.<kebab>", table: "<camelName>", doc?,
  rows: [...] }` (the shape `docs/game-protocol.md` shows). The format checks the envelope, the
  table name and that `rows` holds objects (at most 10 000, TUNED); the row fields are checked by
  the descriptor's `parseRow` when `game.tables.get` reads the table.
- Implementation note (D1): `game.tables.get` caches per Asset ID and drops the entry when the
  Asset changes (hot reload) or the load fails (the next call retries). A key field that is not a
  string and a repeated key are TAE8118 problems besides the row problems.
- Implementation note (D1): `game.actions.pending` counts the calls made through `game.actions`
  and the engine's own built-in calls of `game.room` (`changeLevel`, `saveNow`, inventory `move` and
  `discard`); calls made directly on `game.room.realtime.callAction` are not counted (there is no
  client-side pending event, C1's note). `game.actions` of a Game without realtime is the offline
  one; its `localize` also reads the String Tables with the engine fallbacks.
- Implementation note (D1): `localize` fallbacks for `engine.errors.levelChangeRefused` pick a text
  by the `reason` parameter (`engine.errors.levelChangeRefused.<reason>` in `ENGINE_STRINGS`, the
  five reasons of §17.6) before the general text; `engine.errors.persistenceWriteFailed` has an
  English fallback. `ENGINE_STRINGS` is exported from `@toyart/engine`. Rule I15 (every `engine.*`
  key used in engine code exists in the engine String Tables, `engine_strings_test.ts` of the ui
  package) required adding the 18 keys to `packages/ui/strings/{en,de}.strings.json` (outside D1's
  folders; German texts written by D1). The `<key>.<reason>` lookup is tried in the String Tables
  first as well, so the fallback text only matters without the ui Plugin.
- Implementation note (D1): `game.room.isHost` is true when `RoomJoined.hostPlayerId` is not 0 and
  equals this connection's Player id; the host is not updated when the host leaves until the next
  `RoomJoined` (the protocol has no host-changed message).
- Implementation note (D1): `game.room.requestOwnership`/`releaseOwnership`/`sendEntityMessage` of
  an Entity without `netEntity` (not networked, or not bound yet) fail with TAE8111 whose `status`
  says "not replicated"; no new error code. `onEntityMessage` registered before the World exists
  (during `createGame`) registers once the glue attaches the World.
- Implementation note (D1): `__toyart.room.callAction(tag, payloadBase64)` resolves with the result
  payload as base64; the raw codec copies one MessagePack value, so float32 values are re-encoded
  as float64 (every reader accepts both). `ownerOf(stableId)` reads `replicationOf(world)`;
  `requestOwnership`/`releaseOwnership(stableId)` find the Entity by `uid` (TAE9005 when none).
- Implementation note (D1): `@toyart/engine` re-exports what E's guide imports: `GameActionError`,
  `GameErrorInfo`, `ownershipOf`, `Networked`, `EditPlaced`, the built-in descriptors (`ChangeLevel`,
  `SaveNow`, `InventoryMove`, `InventoryDiscard`, `Saved`, `InventoryChanged`) and the descriptor
  types (`GameActionDescriptor`, `GameEventDescriptor`, `EntityMessageDescriptor`,
  `DataTableDescriptor`, `GameErrorDef`, `PayloadCodec`, `InventorySlot`, `OwnershipOutcome`, …),
  plus `RoomAuthorityAutomation`.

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

### 14.3 Implementation notes

- Implementation note (D1): sandbox. `level.net-yard` has two spawn points named `default` (so two
  Players do not start inside each other), the wind-up toy Player, `crate-a`/`crate-b`
  (`prefab.net-crate`) and `bot` (`prefab.net-bot`). The patrol is the sandbox Component
  `netPatrol` (center, radius, angular speed, angle) and the System `sandboxMultiplayer.netPatrol`;
  it checks `netRemote` per Entity instead of a `without` query, because `netRemote` is registered
  only with the `net` Plugin (offline Games and the importer's headless Game do not have it).
  `netPatrol` is in `multiplayer.replicate`, so a new Delegate continues at the replicated angle.
- Implementation note (D1): the platformer course's portal (`netYardPortal`, x = 140, before the end
  wall) needs `atSpawnPoint` on the course's Player; both change the course's State Hash, so
  `platformer-course.input.json` was regenerated (`deno task recordings`: same end position, new
  hash; the tool also writes the empty Action lists added since M05). In a Room the portal is a
  local Level switch as in M09 (the Room does not follow); a Game that wants the Room to follow
  calls `game.room.changeLevel` instead.
- Implementation note (D2): **blocking engine gap: data tables are not Assets yet.** §8.5 says the
  Asset kind `dataTable` joins the Asset Manifest and `assets:import` handles `*.table.json`, but no
  stream implemented it: `table.` is not an Asset ID prefix (`packages/assets/src/asset_id.ts`,
  core's `AssetTypeName`), the importer skips `content/tables/items.table.json` with TAE7106, so
  the template's `assets.manifest.json` has no `table.items` entry. The server finds data tables
  only through the manifest (§17.6), so the template server (which registers the `items` table as
  §14.1 asks) stops at startup with TAE8925 "the content has no document table.items", and
  `deno task template:smoke --mode run` fails at its browser step (every step before it passes,
  `codegen` included). Needed outside D2: the `dataTable` asset type with prefix `table` and
  extension `.table.json` in `@toyart/core`/`@toyart/assets` (ID pattern, manifest rules, JSON
  Schemas), an importer document format for `type: "table"` documents (envelope check; rows are
  validated by the Game's descriptor at load), and `deno task assets:import` to regenerate the
  template manifest. `game.tables.get` (D1) needs the same entry. Nothing in the template changes
  once the importer writes the entry. The engine-repo tests (`Template/TemplateGame.cs`) add the
  `table.items` entry to their copy of the manifest until then. _(Resolved in integration, §17.6.)_
- Implementation note (D2): **`IGameTables` is not a DI service**, so an `IItemCatalog` (a DI
  singleton) cannot read the table "from the table" (§14.1) directly. The template's `ItemCatalog`
  is filled by a Room hook (`ItemTableLoader : IRoomHooks`, `OnPlayerJoinedAsync` →
  `room.Tables.Get(GameProtocol.ItemsTable)`), which runs before any Game Action of the joining
  Player; inventory restores do not consult the catalog. A later engine change could register the
  loaded `GameTables` as `IGameTables`, and the loader would go away.
- Implementation note (D2): **marbles are networked** (`networked { simulation: "server" }` on the
  `prefab.marble` root). The server knows only networked Level Entities (§5.2, B3's note on
  `Remove` of non-networked Entities), so this is how `CollectMarbleHandler` finds a marble's
  position by Stable ID and removes it through the Edit Layer, and how a dropped marble (an Edit
  Layer `place` of a networked Prefab) becomes collectable again, also after a restart. Offline
  nothing changes (invariant 7).
- Implementation note (D2): **`CollectMarble` details.** "Gone" (TOY1002) also answers a Stable ID
  that is not a `prefab.marble` Entity; "not in reach" (TOY1001) carries the parameter `reach`
  (`1.5`, used by the String Table text); reach is the 3D distance between the Player Character
  and the marble. A full inventory answers the engine's `TAE8935 engine.inventory.full` (the
  contract defines no template error for it). The result's `count` is the number of marbles the
  Player holds afterwards; `MarbleCollected.total` is the same number.
- Implementation note (D2): **`DropMarble`** places `prefab.marble` at the Player Character's
  position (its x, y, z; the Level's marbles also float at y 0.5), places before removing the
  item so an Edit Layer refusal (TAE8940) keeps the marble in the inventory.
- Implementation note (D2): **Server files beyond §14.1:** `Server/Rules/Marbles.cs` (shared names)
  and `Server/Rules/ToyGameRules.cs` (`AddToyGameRules()`, every registration in one place, so
  `Program.cs` and the engine-repo tests register the same set). `Program.cs` calls
  `builder.AddToyArtEngine().UseEmbeddedClient(...).AddToyGameRules()`.
- Implementation note (D2): **client link to the Room.** Systems only receive the World, so the
  template adds Resource `online` (`client/src/online.ts`): `connectOnline(game)` (called in
  `main.ts` after `createGame`) stores `game.room`, `game.actions` and the logger and registers the
  `Bump` handler with `game.room.onEntityMessage`; `joinedRoom(world)` returns them while
  `room.info` is set, else null (offline play). A later engine Resource for `game.room` /
  `game.actions` would replace it.
- Implementation note (D2): **client gameplay files:** `marbles.ts` (offline count unchanged; in a
  Room `CollectMarble` once per Stable ID, the marble despawns through the server's Edit Layer op),
  `marble_drops.ts` (`R` → `DropMarble`; the new marble is not collected again until the Player is
  1 m away), `toy_boxes.ts` (`E` grab / put down, `Q` throw at 6 m/s plus 1.5 m/s up; in a Room
  `requestOwnership`, and `releaseOwnership` 3 Ticks after letting go so the owned update with the
  throw velocity reaches the server first; offline grabs at once), `toy_cars.ts` (`roamCars`
  derives the angle from the position every Tick, so a new Owner continues the loop),
  `toy_bumps.ts` (in a Room, walking into a remote box or car sends `Bump`, at most 3 m/s, every
  0.5 s; the Owner adds it to a box's velocity or reverses a car), `game_input.ts` (Actions
  `throwToy` on Q / gamepad North and `dropMarble` on R / gamepad L1; E is the engine's
  `interact`). The HUD counter shows the inventory's marbles in a Room and "of" held plus lying
  marbles.
- Implementation note (D2): `netRemote` is a Component of the `net` Plugin, which headless Games
  do not register, so the template's Systems check `entity.netRemote` instead of a static
  `without: ["netRemote"]` query (that query throws TAE1001 headless).
- Implementation note (D2): **template packaging.** `dotnet new` excludes `**/*.lock.json` by
  default, which dropped `protocol/protocol.lock.json` from generated Games (their
  `codegen:check` then failed). `.template.config/template.json` now sets the source's `exclude`
  explicitly (`.template.config/**/*`, `**/*.filelist`, `**/*.user`); `deno.lock` stays excluded by
  the existing modifier.
- Implementation note (D2): **the client `codegen` tasks** run
  `.toyart/engine/protocol/game_codegen.ts` with `--config deno.json` (so `@toyart/protocol` in the
  schema outside `client/` resolves through the Game's import map); `check` also type-checks
  `../protocol/schema.ts`. In the engine repo the schema is checked only when imported (codegen,
  `game_codegen_test.ts`): `deno task check` covers `templates/.../client/` only.
- Implementation note (D2): **outside D2's files:** `server/tests/ToyArtEngine.Server.Tests/ToyArtEngine.Server.Tests.csproj`
  gained two linked `Compile` items (the template's `Server/Rules/*.cs` and
  `Server/Generated/*.cs`), as the task asked; `tools/template/template_smoke_checks.ts` gained the
  step id `codegen` (D2 owns `tools/template/`). The template content's JSON Schemas
  (`client/content/schemas/`) were regenerated by `deno task codegen` for the new `toyBox` and
  `toyCar` Components.
- Implementation note (review): **`CollectMarble` order.** The handler checks that the inventory
  has room for one marble without changing it (the same rules as `IInventory.Add`, through the
  injected `IItemCatalog`), then removes the marble through the Edit Layer, and adds the item only
  after the remove succeeded. A remove that returns false, or that the Edit Layer refuses with
  TAE8940 (the Chunk holds `MaxEditOpsPerChunk` ops), answers "gone" (TOY1002) and changes
  nothing: the marble stays and no marble is handed out. Adding first let a full Chunk hand out a
  saved marble on every call. `IEditLayers.Place/Remove/Modify` document the TAE8940 throw.
- Implementation note (review): **the Game protocol has no runtime version check in M10.**
  `Hello` carries only the engine protocol's version and hash; the server never compares the Game
  protocol's `protocolVersion` or `schemaHash` with the client's, so a stale client after a
  breaking Game protocol release can be misread (fields of the same type reordered or renamed).
  The template schema comment and `docs/game-protocol.md` no longer promise that old clients are
  refused; they say the lock protects the release and Players reload after a breaking one. A
  handshake check (an appended `Hello` field checked against the registered `IGameProtocol`,
  `Refused{versionMismatch}`) is deferred to a later milestone.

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

### 15.5 Implementation notes

- Implementation note (A): option validation: `InterestRadius` 1–64, `FarUpdateInterval` 1–1000,
  `MaxOwnershipDistance` > 0, `OwnershipCooldown` ≥ 0, `MaxPendingActionsPerPlayer` 1–1024,
  `Inventory:Slots` 1–1024, `DefaultMaxStack` ≥ 1, `MaxEditOpsPerChunk` ≥ 1, `FlushInterval` ≥ 1 s,
  the spans positive. HTTP statuses of the new codes are in `ServerErrors.cs` (none is an HTTP
  answer today).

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

### 16.4 Implementation notes

- Implementation note (B3):
  `Persistence/PersistenceRestartCoreTests.ARestartKeepsTheSpawnTheInventoryAndThePlacedEntity`
  needs B2's Game Action dispatch and inventory, B1's spawn from the Player save and the
  `JoinCommand.Save` load: in B3's worktree it **skips itself** when the Game Action is not answered
  within 5 s. After integration it must run (not skip) and pass. Its sibling
  `AGracefulStopSavesThePlayerAndClosesEveryConnectionWith1001` runs everywhere (stop < 10 s,
  `Disconnect{serverShutdown}`, close 1001, save on disk after restart). _(Resolved in integration,
  §17.6.)_
- Implementation note (B3): `PersistenceRoundTripTests` covers the restart path B3 owns with a real
  database at Room level (final batch → SQLite → new Room: Edit ops in full, Player save position
  and Game data).
- Implementation note (C1): `server.authority` (`fake_realtime_authority.ts`): ownership requests
  (checks: unknown or not transferable TAE8926, held TAE8927; no distance or cooldown check),
  releases (TAE8930 for non-Owners; delegated Entities go back to the lowest RTT, maybe the
  releaser), `revoked` to the previous Owner, delegation on `tick()` by `authority.rtt` (filled from
  `Ping.rttMs`; 0 ranks last, ties by lowest id), Entity messages (`authority.onEntityMessage`
  verdict), Game Actions (`authority.onGameAction`; default TAE8919; null leaves it unanswered;
  outside a Room TAE8919 `engine.errors.notInRoom`), Edit ops (`authority.addEditOp`; a full
  `EditOps` follows `RoomJoined` only when the Layer has ops) and the Level flow
  (`authority.changeLevel` → `LevelChange`; `LevelStart` plus a full `EditOps` when every member is
  ready; no ready timeout). `FakeRoom` gains `level` (mutable), `worldId` (the Level key),
  `spawnPoint` (fills `RoomJoined.spawn` and places the Player Character), `levelChangeId`,
  `levelChanging`, `ready`, `editOps`, `setOwner`, `resetBaselines`; `FakeEntity` gains `stableId`,
  `networked`, `heldBy`, `ownerRevision`. Snapshots now include owned non-character Entities and
  carry `EntityUpdate.owner` on Owner changes; a leaving member's networked Entities go to Owner 0.
  `fake_game_protocol.ts` is a small hand-written Game protocol for tests.
- Implementation note (D1): production bundle size. The M10 engine glue first grew the eager chunks
  by 5.4 kB gzip over the M09 integration build (sandbox +15.8 kB since M05, over the M06 cap of 12
  kB). The Room extras, the Level flow and the inventory view (`realtime_authority.ts`, imported in
  `RealtimeGlue.begin()` before the first connection; until then `game.room`'s M10 members answer
  like offline, and `onEntityMessage` registrations wait in `EntityMessageHandlers`), the table
  loader (`game_table_rows.ts`, on the first `game.tables.get`) and the raw automation codec now
  load behind `import()`, which leaves +4.3 kB (sandbox +14.7 kB, demo +13.3 kB since M05). The
  rest is eager by design: `game.actions`, the table format (registered in the engine Plugin's
  setup, which the importer's headless Game needs), the Game error texts in both engine String
  Tables (I15) and their English fallbacks, the `__toyart.room` additions and the sandbox's patrol
  bot. `ENTRY_GROWTH_CAP_BYTES` in `apps/sandbox/check_production_bundle.ts` is raised from 12 kB to
  16 kB (TUNED; its test follows). Integrator: if the cap must stay, other eager code has to move
  behind `import()` (the M09 note compensated the same way), for example the JSON debug codec of
  `@toyart/net`. _(Accepted in integration, §17.6.)_
- Implementation note (D1): `authority.e2e.ts` mocks the Vite client's HMR socket (`/?token=…`) in
  both browser contexts: the socket is proxied through the DevHost, and when it drops at the
  restart the Vite client polls and reloads the page once the DevHost answers again, which ended
  the Room in the first runs. The test passes the reconnect and the Level change in about 25 s on
  Windows.
- Implementation note (D1): `authority.e2e.ts` starts the DevHost with a fixed
  `Auth:SigningKey` (a random key per run), so access tokens and refresh cookies stay valid across
  the restart, and restarts it on the same address (`startDevHost` gained an `origin` parameter).
  Before the restart both pages call `saveNow`, because on Windows the harness stops the DevHost
  with `taskkill /F` (no graceful shutdown); on Linux CI `SIGTERM` runs the graceful path as well.
  The pages reconnect through the "Retry now" path (`game.room.reconnect()`) instead of waiting for
  the backoff.
- Implementation note (D2): engine-repo tests: `Template/TemplateGame.cs` starts an `EngineApp`
  with `AddToyGameRules()` and a copy of the template's Content Folder; players move with one owned
  update after a 400 ms pause (the speed check), not a teleport. `Template/TemplateRuleHandlerTests`
  covers TOY1001 (with `reach`), a valid collect (result, Edit op `remove`, `MarbleCollected`,
  `InventoryChanged`), TOY1002, TOY1003, a drop and re-collect, a non-marble Stable ID and the
  `Bump` speed rule. `Persistence/RestartTests` collects two marbles, drops one, stops (asserting
  `Disconnect{serverShutdown}` and < 10 s), restarts on the same database and checks the spawn at
  the saved position, one marble in the inventory, both `remove` ops and the `place` op, and that
  the dropped marble can be collected again.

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

### 17.6 Integration notes

What the integrator changed when merging streams B1, B2, B3, C1 and E onto stream A's seams. Notes
in the sections above marked _(resolved in integration, §17.6)_ describe a seam this section
replaced.

- Integration note: **services.** `AddToyArtEngine` calls `World.WorldServices.Add`, which
  registers `ProjectContentReader` (also as the `IContentDocuments` data tables read through) and
  `LevelCatalog` as `ILevelCatalog`; `PersistenceServices` no longer registers `CodeLevelCatalog`
  (tests still use it). `GameplayServices.Add` registers the shared `GameTables`, and
  `MapToyArtEngine` runs `GameplayServices.Validate` right after the migrations (TAE8925 stops
  startup, as §8.2 says); B2's hosted `GameplayStartupCheck` and `DocumentStoreContent` are gone.
  `table.` is not a Project Document prefix, so data tables are found through the Asset Manifest
  (§5.2 steps 2 and 3), never in the document store.
- Integration note: **Level changes.** The built-in `ChangeLevel` and `IGameRoom.ChangeLevelAsync`
  both go to the Level flow (`Room.TryChangeLevel`, `Room.ChangeLevelAsync`), which checks the
  policy, the key and "one change at a time" once. Every TAE8932 Game error carries `reason`
  (`notInRoom`, `serverOnly`, `notHost`, `invalidLevel`, `inProgress`) and `level`;
  `ChangeLevelAsync` faults with a TAE8932 `ToyArtException`. The host is `Room.HostPlayerId`
  (B1); B2's own host rule and permission check are gone.
- Integration note: **Rule Handler views.** B2's `GameRoomView`, `RoomPlayerView` and
  `Gameplay/Internal/RoomEntitiesView` are the only views; B1's fallback views are removed. Entity
  message handlers get them, resolve from the Room's DI scope (like Game Action handlers) and run
  inside `EnterRoomThread()`. `IRoomEntities.SetOwner` goes to B1's `SetOwnerByRule`: the new Owner
  must be a member or 0, and a Player Character's Owner never moves (the call does nothing then).
- Integration note: **Player data and inventory in saves.** There is one Game data store per
  member: `Persistence.PlayerDataStore` (`RoomMember.PlayerData`) is `IRoomPlayer.Data`, with B2's
  Room-thread check (`ThreadCheck`); B2's copy is removed. It is loaded from the joined save before
  the Room hooks run. The Player save's inventory is the live gameplay inventory
  (`ReadSaveInventory`). At a Level change the member's inventory becomes the one saved in the new
  Game World (empty without a save), restored before the persistence side records the save as
  clean; `InventoryChanged` follows each `LevelStart`, and `IRoomHooks.OnLevelStartedAsync` runs
  after the first one.
- Integration note: **`SaveNow`.** Without a registered `IPlayerSaveRequests` the Room uses its own
  persistence (`SaveNowAsync`): the answer and the `Saved` event follow the writer's commit, with
  `savedAtMs` the commit time; with persistence off (or a code Level) it answers at once with the
  Tick time and no `Saved`.
- Integration note: **Game World application.** `SwitchWorld` (Room start and Level change)
  creates the Level's networked entries, then `AttachGameWorld` applies the Game World: Edit ops in
  order through `SpawnEditLayerEntity` / `DespawnEditLayerEntity` (B1's `SpawnNetworked` /
  `DespawnNetworked`, which keep the Stable ID index; the Chunk index follows each Tick), then the
  persisted states. Loaded and live ops take the same path. B3's fallback load in
  `TickPersistence`, `Room.LoadPlayerSave` and `RoomMember.SaveLoading` are removed: the Level flow
  always attaches a World, and B1's `LoadSaveIfNeeded` loads Player saves for a Level change. The
  old World's dirty records are flushed before the switch (`FlushPersistence`).
- Integration note: **`EditOps{full}` timing.** Attaching a World sends nothing itself;
  `TickPersistence` sends the full list to every member that is not waiting for a `LevelStart`, and
  a member in a Level change (or joining during one) gets it right after its `LevelStart`. The
  client drops `EditOps` whose `worldId` is not its Room's World, which `LevelStart` sets, so
  earlier ops would be lost.
- Integration note: **Prefab reads stay off the Room thread.** `LevelInfo.Prefabs` holds the root
  `networked` settings of every Prefab read with the Level, plus those of the loaded Game World's
  `place` ops (read in the load task, `WithEditPrefabs`). Only a Rule Handler placing a Prefab the
  Level never uses reads it on the Room thread, once per Room (cached): a known gap of invariant 5.
- Integration note: **solo Rooms keep their saves.** When the last seat of a solo Room is released
  (`RoomManager.Leave`, a move to another Room), the manager posts the silent `LeaveCommand` and
  closes the Room with `drainLeaves`; the tick loop runs one more `Tick` after it stops, which
  applies the queued leaves (the leaving Player's save) and flushes the Game World.
- Integration note: **Snapshots to the Owner.** The Owner now gets its own Level-bound Entities as
  spawns (so it binds them by Stable ID, as C1 assumes) and their owner changes, never a transform
  echo; Player Characters and other unbound Entities it owns stay out of its Snapshots (M09).
- Integration note: **code Levels.** B1's reading of invariant 8 stands: a code Level has no Game
  World (`WorldId` ""), no Player saves, no interest filtering. Tests that need persistence use a
  document Level (`PersistenceTestKit.DocumentLevels`, a Level file in
  `PersistenceRestartCoreTests`).
- Integration note: **client against the server.** C1's client matches the C# dispatch: `Ping.rttMs`
  sets `RoomMember.RttMs`; `GameAction` outside a Room is answered TAE8919 `notInRoom`;
  `RequestOwnership`/`ReleaseOwnership` answers carry the request id, delegations and `revoked`
  carry 0; `LevelReady` names the change id and Level the server checks; `LevelStart` carries the
  spawn and the World id before `EditOps{full}`; the Player Character keeps its Net Id across Level
  changes. Component names an Edit op uses are declared on demand and reach the client in the same
  Tick's Snapshot, after the `EditOps`; C1 decodes op blobs once the name is known.
- Integration note: **tests.** New: `server/tests/…/Authority/IntegratedRoomTests.cs` (live
  networked `place`/`remove`, Level change with the new World's ops and inventory, `SaveNow`
  through the Room's writer, the solo-Room drain) and a `MapToyArtEngine` startup validation test.
  Adapted: B2's host and adapter tests (`HostPlayerId`, Player Characters keep their Owner,
  `PlayerDataStore.Version`), B3's save-load test (posts `PlayerSaveLoadedCommand`), the restart
  tests (a Level document; the action test no longer skips), and `GameplayApiTests` (the wired
  defaults; the items table through a manifest).
- Integration note: **docs.** `docs/multiplayer.md` states the code-Level and per-World inventory
  rules and the `SetOwner` limits; the server README lists the `Content/` module; the
  `docs/features.md` rows NET-08, SRV-29 and SRV-34 now say what M10 shipped. The stream notes
  folder `docs/architecture/m10-notes/` is folded into this document and deleted.
- Integration note: **left for D1, D2 and the milestone close.** D1 did the first three (§13.6:
  the `@toyart/engine` re-exports, the English fallbacks with the `reason` values, the client wiring
  of `levelFlow`, `sendLevelReady` and `onEntityMessage`). Still open: the roadmap page, the
  `AGENTS.md` status and the root `README.md` status when M10 is done. Player save loads still block
  the joining connection's receive loop (B1 suggests an async dispatch later).

Second integration pass: streams D1 and D2 merged onto the integrated branch.

- Integration note: **data tables are Assets (D2's blocker, §14.3).** D1's `dataTable` Asset kind
  (prefix `table`, `.table.json`, document format `table` v1, §13.6) is exactly what D2 found
  missing. After the merge `deno task assets:import` writes `table.items` into the template's
  `assets.manifest.json`, so the template server finds its items table at startup (no TAE8925) and
  `template:smoke --mode run` passes its browser step. `Template/TemplateGame.cs` no longer adds the
  manifest entry to its content copy: the engine-repo tests read the committed manifest, so they
  fail if the importer stops listing the table.
- Integration note: **bundle cap accepted at 16 kB.** `ENTRY_GROWTH_CAP_BYTES` stays at D1's 16 kB
  (sandbox +14.7 kB, demo +13.3 kB gzip since M05; the 8 kB warning still prints). The candidate
  D1 named, `@toyart/net`'s JSON debug codec (`encodeMessageJson`/`decodeMessageJson`, about 51 kB
  of source), is generated into the same `protocol.g.ts` as the binary codec, which Rollup cannot
  split. Moving it needs a second generated TS module from `protocol/codegen/ts_codegen.ts` and a
  transport that loads it before connecting with `encoding: "json"`: a protocol codegen change
  outside M10's scope, left as the follow-up that can bring the cap back to 12 kB.
- Integration note: **exit criterion 1 test.** `packages/protocol/game_codegen_test.ts` no longer
  returns early when the template has no schema (D2 added it). It now also asserts that the schema
  defines `CollectMarble` (tag 10001, `TOY1001`/`TOY1002` with their keys) and the `table.items`
  table, and compares the generated lock with the committed one. The other §16.1 tests were checked
  against their exit criteria: each runs (no skips: 858 C# tests passed, 0 skipped) and asserts
  the outcome next to a control case (the in-reach collect, the near Chunks, the saved position
  rather than the spawn point).
- Integration note: **the template's `protocol/schema.ts`** is outside the root `fmt`, `lint` and
  `check` (the root `deno.json` excludes `templates/` except the client). The Game codegen test,
  `codegen:check` and the generated Game's `deno task check` (run by `template:smoke`) cover it.
- Integration note: **e2e.** D1 saw the Remote Copy jitter assertion of `rooms.e2e.ts` fail once,
  right after `authority.e2e.ts`. In the integration run the `authority`, `rooms` and `server`
  shards passed together (authority 29 s, rooms 21 s, server 19 s). The `rooms` shard needs watching
  in CI.

### 17.7 Implementation notes

- Implementation note (E): `docs/game-protocol.md` (new guide), `docs/multiplayer.md`,
  `docs/README.md`, `docs/architecture/overview.md`, `docs/adr/README.md` (rows 0072–0076),
  `docs/features.md`, `CONTEXT.md`, `server/src/ToyArtEngine.Server/README.md`,
  `packages/protocol/README.md` (stream A wrote it; E appended a "Using it in a Game" section).
- Implementation note (E): `docs/features.md` has no status column; earlier milestones appended an
  "Mnn: …" sentence to the description and wrote "part deferred (Mnn)" where a part waits. The 19
  M10 rows follow that style; the per-milestone status table lives on the roadmap page, which this
  stream must not edit (integrator: mark the 19 IDs done there).
- Implementation note (E): rows outside the 19 still describe M10 as future work and need the
  integrator's sentence once the code lands: NET-08 ("Ownership Transfer and client-spawned
  Entities: M10"), SRV-29 ("Saves: part deferred (M10)") and SRV-34 ("persisting them comes with
  Saves (M10)"; M10 persists blobs of `persist: true` Networked Entities and Edit ops). _(Resolved
  in integration, §17.6.)_
- Implementation note (E): the guide's client example imports `GameActionError` from
  `@toyart/engine`, because Game code imports only the engine. Today only `@toyart/net` exports it;
  D1 should re-export `GameActionError`, `GameErrorInfo`, `ownershipOf` and the built-in descriptors
  (`ChangeLevel`, `SaveNow`, `InventoryMove`, `InventoryDiscard`, `Saved`, `InventoryChanged`) from
  `@toyart/engine`, or the guide must change. _(Resolved by D1, §13.6.)_
- Implementation note (E): per-Room handler lifetime. The contract says "a Game may register them
  scoped to the Room by lifetime `Scoped`". Stream A's `AddGameActionHandler` calls
  `TryAddSingleton<THandler>()`, so the guide documents registering the type first with
  `builder.Services.AddScoped<THandler>()`. B2 must resolve handlers from one DI scope per Room for
  this to hold. _(Resolved in integration, §17.6.)_
- Implementation note (E): the guide states that `IRoomHooks` methods run on the Room thread under
  the same rules as Rule Handlers (the contract does not say where they run). B2 should confirm or
  the sentence changes. _(Resolved in integration, §17.6.)_
- Implementation note (E): `game.actions.localize` is documented as formatting the key with the
  parameters, falling back to the engine's English text for `engine.*` keys and to the code
  otherwise (contract §13.2). Game error parameters are strings, used as ICU-style `{name}`
  placeholders in String Tables.
- Implementation note (E): the server README drops the M09 sentence "On host stop every client gets
  `Disconnect serverShutdown` (best effort within 2 s)" in favour of the M10 graceful-shutdown
  section (§10.7), and the error range now reads TAE8501–TAE8941.
- Implementation note (E): the overview's server diagram replaces the planned "Game Worlds (M10,
  M13)" and "Rules (M10)" nodes with the modules M10 ships (`World/` Level catalog, `Gameplay/`,
  `Persistence/`) plus a dashed "Open Worlds (M13)"; stream B1's `Content/` folder
  (`ProjectContentReader`) is described as "the Project content" and not drawn separately because it
  did not exist yet in this worktree. Add a `Content/` row to the README's module table when it
  lands.
- Implementation note (E): `@toyart/protocol` appears in the overview's package diagram as a tooling
  package importing only `core` (the layering test's rule).
- Implementation note (E): the guide's Testing section says no Rule Handler test kit ships to Games
  in M10 (`RoomTestKit` lives in `server/tests/`; QA-16 `RoomFixture` comes later) and points to
  `TemplateRuleHandlerTests` (D2). The fake realtime server of `@toyart/net` is not exported, so it
  is not offered to Games.
- Implementation note (E): `CONTEXT.md` adds the 14 terms of §17.4 (Networked Entity, Delegate,
  Held, Entity message, Game protocol, Game tag, Data table, Server-visible Component, Game World
  id, Edit op, Player save, Host, Level change, Invite link), widens Edit Layer to Levels, names the
  Player Character in Interest Management, and adds a "Host" line to the flagged ambiguities (the
  Owner entry already avoids "host").
- Implementation note (E): `packages/net/README.md` and `packages/world/README.md` (spatial index),
  the template's `README.md`/`AGENTS.md`, `AGENTS.md` status and map, the root `README.md` status
  and the M10 roadmap page (contract §17.3) were excluded from this stream's task.
- Implementation note (E): `docs/errors.md` is stream A's; every code the guides link
  (TAE8112–TAE8118, TAE8201, TAE8202, TAE8917–TAE8941) has an anchor there.

---

## 18. Deferred

Open World scope and streaming of Edit Layers and persistent Entities (M13), Edit Layer compaction,
terrain and Kit Piece ops (M12/M13), Interest Management hysteresis and bandwidth budgets (NET-19),
nested networked Prefab instances, `deno task dev --clients N` in generated Games, Save slots and
offline single-player Saves (M16+), server-visible Component writes from Rule Handlers, a runtime
Game protocol version check in the `Hello` handshake (review note in §14.3).
