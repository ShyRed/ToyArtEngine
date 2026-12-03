# M13 implementation notes: Seed stage

Deviations from and additions to [the M13 contract](../m13-runtime-api.md) made by the Seed stage.
Folded into the contract's "Implementation notes" at integration.

## Level format v5 and shipped documents

- Implementation note (Seed): shipped Level documents stay at v4 (stream G migrates them).
  Until then `deno task assets:check` reports TAE7105 for them, and three tests compare the
  committed file after migrating it to the current format: `committed_documents_test.ts` (ajv sees
  the migrated document), `apps/demo/src/demo_levels_save_test.ts` and
  `apps/sandbox/src/assets_demo_test.ts`. Once the files are v5 the migration is a no-op.
- Implementation note (Seed): the document form of `settings.openWorld` lets every key be omitted
  (`rings`, each radius, `bounds`, `seaLevel`); `readOpenWorldSetting` fills the defaults. The
  module also exports `checkOpenWorldSetting(levelBody, problems)` (used by `levelFormat.validate`)
  and `MAX_STREAMING_RING_RADIUS`; the JSON Schema fragment is `src/schemas/open_world_schema.ts`.
- Implementation note (Seed): C# `LevelInfo` gains `OpenWorld` (null for a plain Level and for a
  malformed setting) and `OpenWorldProblems` (each problem starts with its field path). As M12 does
  for `settings.recipe`, each problem is also logged as a TAE8918 Level problem; stream A refuses to
  host a Level with problems (TAE8944). `OpenWorldSettings`, `StreamingRings` and `ChunkBounds` are
  internal records like `LevelInfo`.

## Protocol

- Implementation note (Seed): the TS names of the generated `ChunkSummary` message and `EditOpRef`
  struct are taken, so the client store's value type is `ChunkSummaryData`, and `@toyart/net`
  exports `OpenWorldInfoData = Readonly<OpenWorldInfo>` and `EditOpRefData = Readonly<EditOpRef>`.
- Implementation note (Seed): `RealtimeConnection` dispatches `ChunkRequest` and `ChunkRelease` to
  the partial methods `DispatchChunkRequest` and `DispatchChunkRelease` (stream A,
  `RealtimeConnection.OpenWorld.cs`); until they exist the messages are ignored instead of being
  rejected as unexpected.

## TS stubs

- Implementation note (Seed): `RealtimeClient.chunks` is not added yet; stream C adds the member,
  the dispatch of `ChunkRefused`/`ChunkSummary`/`ChunkEdits` and any constructor parameters of
  `RealtimeChunks`, `ChunkSummaryStore` and `EditLayerStore` (the seed classes have none).
  `RealtimeChunks.known` returns the named type `KnownChunk`; `ChunkSummaryStore` has a `version`.
- Implementation note (Seed): `GameActionOutcome<T>` did not exist; it is defined in
  `packages/engine/src/open_world/open_world_types.ts` as `{ ok: true; result } | { ok: false;
  code; key }`, with `KitPieceEditInput`, `TerrainBrushInput` (metres) and `OpenWorldChunkData`.
- Implementation note (Seed): every Game gets the inactive `game.openWorld`
  (`open_world_facade.ts`): no Chunks, `whenSettled` resolves at once, zero stats; `teleport`
  throws and the edit calls reject with "M13: not implemented". Stream D replaces it.
- Implementation note (Seed): the editor declares its own `TerrainBrushInput` (same shape as the
  engine's) and `EditorChunkInfo { key, state, stalled, failed, editOps }` in
  `packages/editor/src/open_world_seam.ts`.
- Implementation note (Seed): the `water` colours are `field.hex` fields (validated `#rrggbb`)
  rather than free strings. `streamedChunk` is registered by the engine Plugin; `water` with the
  render Components.

## Errors, strings, logging

- Implementation note (Seed): the catalogs know only the levels `error` and `warn`, so TAE7504,
  TAE8121, TAE8122, TAE9025, TAE9027, TAE9613 and TAE9614 ("information") are `warn`.
- Implementation note (Seed): the log category is `ToyArtEngine.OpenWorld`
  (`ToyArtLogCategories.OpenWorld`, TS name `openWorld`), following the DEV-11 prefix rule rather
  than `ToyArt.OpenWorld`.
- Implementation note (Seed): the String Table keys of §18 are in `packages/ui/strings/en` and
  `de` and in the engine fallbacks (`ENGINE_STRINGS`). TAE8958 travels as a Game error with the
  existing key `engine.errors.levelChangeRefused` (`EngineGameErrors.OpenWorldLevelChange`).

## Server

- Implementation note (Seed): `OpenWorldOptions.EditPermission` is a case-insensitive string like
  `Realtime:LevelChange` (`OpenWorldOptionsValidation.ParseEditPermission`). Validated ranges not
  in the contract: `MaxQueuedRequests` 1..1024, `MaxChunkRepliesPerTick` 1..64,
  `MaxBrushRadius` 0.25..32 m. TAE8961 is thrown after the TAE8503 checks of the other sections.
  `Realtime:Bandwidth:BytesPerSecond` (≥ 1024) and `Realtime:DistantUpdateInterval`
  (≥ `FarUpdateInterval`) are TAE8503 problems of the Realtime section.
- Implementation note (Seed): `EditOperation.Terrain` and `.KitPiece` are init properties, not
  positional parameters, so existing constructor calls stay valid.
- Implementation note (Seed): `CriticalGeneratorRegistry.TryGet(name, version, out)` and
  `Latest(name)` work over the M12 one-version-per-name registry; stream B keys it by
  (name, version) and adds TAE8942 for a duplicate pair.
- Implementation note (Seed): Room commands (`Rooms/RoomCommand.OpenWorld.cs`):
  `ChunkRequestCommand`, `ChunkReleaseCommand`, `ChunkLoadedCommand` (ops, `EditChunkInfo`,
  `PersistedEntity` list or an error, with the slot's load serial), `ChunkCriticalReadyCommand`
  (reuses `CriticalLoadResult`, with the revision) for stream A; `ChunkCompactedCommand` and
  `ChunkUpgradedCommand` for stream B. Eviction runs in the `TickOpenWorld` hook, not as a command.
- Implementation note (Seed): `partial void` hooks in `Room.cs`. Stream A: `IsOpenWorldRoom(ref
  bool)` (sets `RoomInfo.openWorld`), `DescribeOpenWorld(member, ref OpenWorldInfo?)` (fills
  `RoomJoined.openWorld`), `ApplyChunkRequest`, `ApplyChunkRelease`, `ApplyChunkLoaded`,
  `ApplyChunkCriticalReady`, `TickOpenWorld`, `OnMemberJoinedOpenWorld`,
  `OnMemberLeavingOpenWorld`, `OnMemberResumedOpenWorld`. Stream B: `ApplyChunkCompacted`,
  `ApplyChunkUpgraded`, `TickWorldEdits`. `IEditLayers.Terrain`, `PlaceKitPiece` and
  `RemoveKitPiece` throw `NotImplementedException` in `Room.EditLayers.cs` (stream B).
- Implementation note (Seed): `IOpenWorlds` is registered as the internal `OpenWorlds`
  (`OpenWorld/Internal/OpenWorldServices.cs`): `List()` is empty; `ChunksAsync` (stream A) and
  `UpgradeAsync` (stream B) throw `NotImplementedException`.
