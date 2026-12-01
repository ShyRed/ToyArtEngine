# M10 implementation notes: stream A

Deviations from and decisions left open by [m10-runtime-api.md](../m10-runtime-api.md), for the
integrator to fold into the contract.

## Protocol package and codegen (§4)

- Implementation note (A): `@toyart/protocol` holds the DSL (`mod.ts`), the shared model
  (`src/model.ts`, `buildModel(schema, "engine" | "game")`), the lock (`src/lock.ts`), the TAE82xx
  catalog (`src/protocol_errors.ts`, moved from `protocol/codegen/codegen_errors.ts`), the shared TS
  record code (`src/ts_records.ts`) and the C# helpers (`src/cs_shared.ts`). The engine-only
  generators (envelopes, JSON codec, `[MessagePackObject]` classes, fixtures) stay in
  `protocol/codegen/` and import them. `protocol/dsl.ts` re-exports `@toyart/protocol`.
- Implementation note (A): `MessageDef` gains `kind: "message"` so a Game schema can be checked for
  messages; every DSL value now has a `kind`.
- Implementation note (A): payload structs are named `<Name>Request`, `<Name>Result`,
  `<Name>Event`, `<Name>Message` with a generated doc; they are owned by their item (need not be
  exported) and are not part of `model.structs`. A server-visible Component `name` must be camelCase;
  its C# type is `<Pascal>ComponentData` and its descriptor `GameProtocol.<Pascal>Component`. Data
  table names are camelCase; the TS descriptor is `<name>Table`, the C# one `<Pascal>Table`; the
  Asset ID must match `table.<kebab-name>`.
- Implementation note (A): tags must be unique across actions, events and Entity messages (message
  ids are a separate space). Game errors: camelCase names, code 1–16, key 1–128 characters.
- Implementation note (A): the lock gains `gameActions`, `gameEvents` and `entityMessages` (tag,
  name, fields); data tables and server Components are not wire items and are not locked. Locks
  written before M10 read as having none. The schema hash covers Game items only when a schema has
  them, so a schema without them keeps its hash.
- Implementation note (A): the Game codegen CLI needs only `--allow-read --allow-write`, so it does
  not run `deno fmt`: `game_protocol.g.ts` starts with `// deno-fmt-ignore-file` and
  `// deno-lint-ignore-file`, and the Game lock is two-space JSON. `GameCodegenResult` gains
  `stale` (the files that differ; in check mode nothing is written). `renderGameProtocol` and
  `buildGameModel` are exported for the engine codegen and tests.
- Implementation note (A): the engine's built-in descriptors: TS in `protocol.g.ts` (exported from
  `@toyart/net`); C# in the generated `server/src/ToyArtEngine.Server/Gameplay/EngineActions.g.cs`
  (`EngineActions : IGameProtocol`, written by the Game C# generator with the engine's enums and
  structs taken from `ToyArtEngine.Protocol`), not in `Protocol.g.cs` (that assembly cannot see the
  Gameplay descriptor types).
- Implementation note (A): `deno task codegen` also writes the test Game protocol
  (`packages/protocol/testdata/test_game_schema.ts` → `testdata/generated/game_protocol.g.ts`,
  `testdata/protocol.lock.json`, `server/tests/ToyArtEngine.Server.Tests/Protocol/Generated/TestGameProtocol.g.cs`,
  namespace `ToyArtEngine.Server.Tests.Protocol.Generated`) and `schemas/fixtures/protocol/game-payloads.json`
  (payload cases plus server Component blob cases). When `templates/content/toyart-game/protocol/schema.ts`
  exists it writes `client/src/generated/game_protocol.g.ts`, `Server/Generated/GameProtocol.g.cs`
  (namespace `ToyGame.Server.Generated`) and `protocol/protocol.lock.json` there; `codegen:check`
  checks all of them.
- Implementation note (A): the QA-06 fixture sampler rotates int64 fields through their own samples
  so the 64-bit MessagePack forms stay covered as fields are appended.

## `@toyart/net` (§12)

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

## Engine seams (§13), outside stream A's folders

- Implementation note (A): `GameRoom extends GameRoomExtras` (`net/room_extras.ts`, with
  `InventoryView` and `LevelFlowState`); `game.actions` / `game.tables` types and their pre-wiring
  implementations are in `net/game_actions.ts`. `RealtimeGameRoom` answers the M10 members like
  offline (TAE8111) until D1 wires them; `game.tables.get` rejects with TAE8118 until the Asset
  loader is wired (offline included). These and `packages/engine/src/{game.ts,game_handle.ts,mod.ts,resolve_options.ts}`
  edits are seams for D1.
- Implementation note (A): connection Screen kind `waitingForPlayers` has engine content (title
  `engine.net.waitingForPlayers.title`, body `engine.net.waitingForPlayers.body`, no buttons); the
  two strings were added to `packages/ui/strings/{en,de}.strings.json`.
- Implementation note (A): small test updates outside stream A's files, required by the new fields
  and the new Plugin: `packages/engine/src/create_game_test.ts` (Plugin list),
  `packages/world/src/entities/builtin_flags_test.ts` (two rows), the net replication tests
  (`netRemote` data), `packages/editor/src/session/remote_copies_edit_test.ts` and
  `tools/server/realtime_smoke_test.ts` (new required message fields). The template's
  `client/deno.json` gained the managed `@toyart/protocol` entry (Client Sync writes it in Games).

## Server seams (§2, §5.5, §6.1, §8–§10, §15.4)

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
  persistence join hooks run after it, so their messages follow `RoomJoined`.
  `OnMemberDisconnected` also runs when a slow consumer is disconnected.
- Implementation note (A): `Room.Level` has a private setter; `Room.WorldId`, `HostPlayerId` and
  `LevelChangeId` exist (private setters) and fill `RoomJoined`. `RoomMember` is `partial` (streams
  add per-member state in their own files) and has `RttMs`, `JoinedAtMs`, `JoinedSave`.
  `ServerEntity` has the §6.1 fields; Player Characters get `IsPlayerCharacter = true`.
- Implementation note (A): Rooms reach the M10 services through `RoomServices(Levels, Worlds,
  Saves, Gameplay, Provider)` (`Rooms/RoomServices.cs`); the DI `RoomManager` constructor takes the
  `IServiceProvider`; the test constructor and `RoomTestKit` take an optional `RoomServices`
  (default `RoomServices.Empty`). `RoomManager.PostToRoom(player, command)` posts any Player command.
- Implementation note (A): `RoomSettings` carries every M10 option already parsed
  (`LevelChangePolicy` enum in `Configuration/GameplayOptionsValidation.cs`).
- Implementation note (A): internal seams `ILevelCatalog`/`LevelInfo`/`CodeLevelCatalog` in
  `World/LevelInfo.cs`; `IWorldStore`, `IPlayerSaveStore`, `GameWorldData`, `PersistedEntity`,
  `PlayerSave` (absolute positions in metres) and `IRoomShutdown` with empty implementations in
  `Persistence/PersistenceStores.cs`, registered by `PersistenceServices.Add` with `TryAdd` (B1/B3
  replace them). The realtime shutdown calls `hub.BeginShutdown()`, then
  `IRoomShutdown.ShutdownAsync(Persistence:ShutdownTimeout)`, then the M09 disconnects.
- Implementation note (A): while shutting down, a new connection is refused at once and a `Hello`
  is refused (`Refused{shuttingDown}`, TAE8917, close 1001).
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
  `IItemCatalog` is `DefaultItemCatalog` in `Gameplay/GameplayServices.cs`. `EngineGameErrors`
  holds the engine's Game errors with their `engine.*` keys and `ToWire`.
- Implementation note (A): the §15.3 and §10.6 instruments are in `Diagnostics/ToyArtMetrics.Gameplay.cs`
  (`RecordGameAction`, `RecordOwnership`, `RecordDelegation`, `RecordEntityMessage`,
  `RecordInterestRelevant`, `RecordPersistenceBatch`, `RecordPersistenceFailure`).
- Implementation note (A): option validation: `InterestRadius` 1–64, `FarUpdateInterval` 1–1000,
  `MaxOwnershipDistance` > 0, `OwnershipCooldown` ≥ 0, `MaxPendingActionsPerPlayer` 1–1024,
  `Inventory:Slots` 1–1024, `DefaultMaxStack` ≥ 1, `MaxEditOpsPerChunk` ≥ 1, `FlushInterval` ≥ 1 s,
  the spans positive. HTTP statuses of the new codes are in `ServerErrors.cs` (none is an HTTP
  answer today).
