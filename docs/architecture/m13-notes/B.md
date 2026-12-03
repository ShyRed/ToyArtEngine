# M13 implementation notes: stream B (server edits and Generator pins)

Deviations from and additions to [the M13 contract](../m13-runtime-api.md) made by stream B.
Folded into the contract's "Implementation notes" at integration.

## Seams with stream A

- Implementation note (B): the Room gets the Chunk slots through the settable property
  `Room.OpenWorldChunks` (`IOpenWorldChunks?`, `Room.WorldEdits.cs`); stream A sets it when the Room
  hosts an Open World Level. Null means a Room on a Level: the Level's Chunk is the only editable
  Chunk (terrain from the Room's M12 Critical Data), ops go to every member as in M10, and the Room
  never compacts (invariant 2).
- Implementation note (B): stream B's `IChunkEditLayers` is `Room.ChunkEditLayers`.
  `Load` also applies the Chunk's place/remove/modify ops to the Entity store (as `AttachGameWorld`
  does for a whole Game World), so stream A calls it before applying the Chunk's persisted Entity
  states. `Evict` forgets the layer and any pending compaction.
- Implementation note (B): `ChunkUpgradedCommand` is applied by stream B (terrain sums are dropped;
  the deltas stay) and then handed to `partial void ReplaceChunkCritical(ChunkUpgradedCommand)`,
  declared in `Room.WorldEdits.cs`, which stream A implements to replace the slot's Critical Data
  and push `CriticalData` with the new revision to the Chunk's subscribers.
- Implementation note (B): `BroadcastEditOp` (place, remove, modify and the new ops) goes through
  `IOpenWorldChunks.Broadcast` in an Open World Room. `ToWire` now carries `terrain` and `kitPiece`.
- Implementation note (B): `IWorldStore.LoadChunkAsync(worldId, chunk, ct)` is a default interface
  method (empty Chunk) returning `ChunkWorldData(Ops, Info, Revision, Entities)`;
  `DatabaseWorldStore` implements it with `EditOpRepository.ListChunkAsync`,
  `EditChunkRepository.GetAsync` and `WorldEntityRepository.ListChunkAsync`. `Info.LastSeq` is the
  larger of the row's `last_seq` and the last stored op.
- Implementation note (B): pins reach the planner as `CriticalChunkRequest.VersionPins`
  (`IReadOnlyDictionary<string, int>?`, an optional last positional parameter; part of the in-flight
  sharing key). Stream A's slot load resolves them with the internal
  `IGeneratorPins.ResolveAsync(worldId, chunk, recipe, ct)` (Chunk pin, else world pin, else the
  Recipe's version, which is recorded as the world pin at once) off the Room thread. A world pin
  whose Generator name no longer matches the step is ignored.

## Edits

- Implementation note (B): the built-in actions are added by one loop in `BuiltInActions.For`
  (`WorldEditActions.For`), with `GameActionOptions { RequirePlacedCharacter = false,
  MaxPerSecond = 1000 }` so the per-Account quota, not the engine's per-Player rate, is what clients
  meet. TAE8940 (Chunk full) answers a Game error with code TAE8940 and key
  `engine.errors.invalidEdit`.
- Implementation note (B): `Editors` permission uses an internal `IProjectEditorCheck` when one is
  registered (tests), else `CriticalPreviewPermission.MayPreviewAsync`; a lookup failure denies.
- Implementation note (B): the `ToyArt:OpenWorld` edit settings reach the Room as
  `RoomSettings.WorldEdits` (`WorldEditSettings`: permission, quota, brush radius in mm,
  `CompactEvery`).
- Implementation note (B): brush smoothing averages the 3 × 3 block including the sample itself;
  samples of Chunks that are not loaded are left out of the mean. A border sample takes its current
  height from the Chunk whose interior holds it, and every owner gets the same delta.
  `IEditLayers.Terrain` converts metres to mm and `Strength` × 1000 (mm or per mille).
- Implementation note (B): a Kit Piece cell is identified by (kit, cell size, layer height, x, y,
  z). In an Open World Room its Chunk must be Active (the seam exposes no other Critical Data test);
  in a Room on a Level it must be the Level's Chunk. Removing an empty cell through `EditKitPiece`
  answers `op` with the Chunk's last seq (at least 1, the protocol's minimum) and writes nothing.

## Compaction and persistence

- Implementation note (B): a due Chunk (`CompactEvery` new ops) is folded, the Room flushes every
  unsaved record first, then hands a batch with `PersistenceBatch.Compactions` to the writer; the
  folded layer is swapped in (and `compactedThrough` moves) only when `ChunkCompactedCommand`
  reports success. A failure logs TAE8957 and retries after `Persistence:FlushInterval`. Without
  persistence the fold applies at once. Ops of a failed earlier batch that a later compaction
  covers are not written again (`EditLayerState.ReturnUnsaved`).
- Implementation note (B): fold details beyond ADR 0089: modifies of a Level Entity merge into its
  first modify, a remove drops the modifies before it, a final Kit Piece remove vanishes with the
  cell, and terrain folds into one height op plus one op per painted material, numbered with the
  latest terrain seqs.
- Implementation note (B): `Resync` resets also when `knownEditSeq` is above the Chunk's last seq
  (a client that saw ops the server lost before a flush).
- Implementation note (B): the committer upserts `edit_chunks` for every Chunk a batch touches:
  `last_seq` never decreases, `op_count` is recounted, `compacted_through` changes only with a
  compaction, `revision` only with an upgrade (`EditChunkRepository.BumpRevisionAsync`).
- Implementation note (B): migration 0004 also adds the index `world_entities_chunk` for the
  per-Chunk Entity load.

## Generator pins and upgrades

- Implementation note (B): `CriticalGeneratorRegistry.TryGet(name)` returns the newest version;
  added `LatestVersions` and `IsRegistered(name, version)`; `All` lists every version (name, then
  version), and so does the catalog. The janitor deletes rows of unregistered versions of
  registered Generator names only; rows of unknown Generator names stay untouched, as in M12.
  `schemas/critical-generators.json` is unchanged (one version per built-in).
- Implementation note (B): `OpenWorlds` takes an `OpenWorldUpgrades` (registered in
  `OpenWorldServices`); an upgrade regenerates first and writes the Chunk pins and the revision only
  on success; it posts `ChunkUpgradedCommand` to the running Open World Room of the Game World (found
  through `RoomManager.Rooms`). Failure messages start with `TAE8960`.
- Implementation note (B): `POST /api/worlds/{worldId}/upgrade` is mapped by
  `OpenWorldUpgradeEndpoint.Map` from `MapToyArtEngine`; its JSON is read and written by hand. A
  malformed body answers a TAE8960 problem.

## Not done in stream B

- `toyart.openworld.edits` and `toyart.openworld.compactions` metrics (`ToyArtMetrics` is shared);
  the counters can hook into `WorldEditActions` and `Room.SwapIn` at integration.
- `ICriticalWorld` with terrain edits applied (§11.5) for Rooms on Levels.

## Files outside stream B's list

- `Gameplay/Internal/BuiltInActions.cs` (one loop), `Rooms/RoomSettings.cs` (`WorldEdits`),
  `Hosting/ToyArtEngineHostingExtensions.cs` (one `Map` line), `OpenWorld/Internal/OpenWorlds.cs`
  (constructor and `UpgradeAsync`), `OpenWorld/Internal/OpenWorldServices.cs` (one registration).
- Tests updated for the new contract: `CriticalRegistryTests` (two versions of one name are valid),
  `MigrationRunnerTests` (migration 0004).
