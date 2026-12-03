# M13 implementation notes: stream A (server Open World host)

Deviations from and additions to [the M13 contract](../m13-runtime-api.md) made by stream A.
Folded into the contract's "Implementation notes" at integration.

## Hosting and slots

- Implementation note (A): `RoomManager` is now `partial`; Open World routing lives in
  `RoomManager.OpenWorld.cs`. Create, quick join and join by Level go to the one Open World Room
  (public, `MaxPlayersPerWorld` seats, `HadOtherMember` set so it closes after `EmptyRoomTimeout`
  rather than with its creator's seat). Single-player mode keeps its private one-seat Rooms (they
  still host the Open World). A Level with `OpenWorldProblems` is refused with
  `RoomRefused{invalidLevel}` and TAE8944.
- Implementation note (A): `Room.HostsOpenWorld` (init, set by the manager) decides every Open World
  path; `RoomSettings.OpenWorld` (`OpenWorldRoomSettings`) carries `ToyArt:OpenWorld`,
  `MaxPlayersPerWorld`, `Realtime:Bandwidth` and `DistantUpdateInterval`, including the edit options
  for stream B.
- Implementation note (A): an Open World Room starts with an empty Game World (`Room.LevelLoading.cs`
  takes `GameWorldData.Empty` instead of the whole-world load) and loads each Chunk through
  `IWorldStore.LoadChunkAsync`, a default interface method that filters `LoadAsync`;
  `DatabaseWorldStore` overrides it with `Storage/ChunkReads.cs` (reads `edit_chunks` only when the
  table exists, else derives last seq and op count from `edit_ops`; revision 1). `ChunkReads`
  decodes `components` as M10 does: stream B's `$terrain`/`$kitPiece` decoding must be shared with it
  (or its `EditOpRepository.ListChunkAsync` used) at integration.
- Implementation note (A): the M12 home-Chunk Critical Data load at start and its `CriticalData`
  push on join stay as they are (spawns at critical spawn points need it); every slot, the home
  Chunk's included, loads through the provider again (a cache hit).
- Implementation note (A): Chunks within `ActivationRadius` of a placed Player Character get slots
  (and loads) even without a request. Eviction uses the Tick's `nowMs` (the tick loop's
  `TimeProvider`); tests drive it with the kit's manual clock instead of a `FakeTimeProvider`.
- Implementation note (A): eviction calls `FlushPersistence()` (all dirty records, not only the
  Chunk's) and remembers the in-flight batch ids; slots created while they are in flight start
  loading only once the writer reported them. A batch that fails after eviction loses the evicted
  Chunk's unsaved Entity states (the Entities are no longer in memory to be marked dirty again).
- Implementation note (A): persistent Entities of a loaded Chunk that are not in memory are spawned
  again from the Level entry or the Prefab's `networked` settings; ones in memory take the stored
  state only when they are clean and unowned. A slot whose store load or generation failed answers
  `CriticalUnavailable` (generation only) and `ChunkRefused{unavailable}`, then is dropped, so the
  next want retries.
- Implementation note (A): `IChunkEditLayers` is found through the partial hook
  `ProvideChunkEditLayers` (stream B), else a registered service, else `MemoryChunkEditLayers`
  (keeps loaded ops, resyncs per §13.5, sums terrain deltas). Stream B's `Load` is expected to apply
  the Chunk's ops to the Entity store (`ApplyEditOp`), `Evict` to drop them from the Room's
  `EditLayerState`. `OpenWorldInfo.canEdit` is `EditPermission == Players` unless B's partial hook
  `CanMemberEdit` says otherwise. M10's `EditOps{full}` on join is not suppressed in Open World Rooms
  (stream B owns `Room.Persistence.cs`/`Room.EditLayers.cs`).
- Implementation note (A): `OpenWorldChunkDump` is a list of canonical lines (revision, payload
  hashes, Edit Layer ops, persistent Entities with transform and blobs; no Net Ids);
  `Room.DumpChunk(chunk)` builds it.
- Implementation note (A): `ICriticalWorld` of an Open World Room (`OpenWorldCriticalWorld`):
  `Revision` is the home Chunk's, `Objects` lists the Gameplay Objects of every Active Chunk with
  Chunk-local positions (as M12's), heights apply the summed terrain deltas.

## Requests and replies

- Implementation note (A): queues are served in `TickOpenWorld`, which runs before `SendSnapshots`,
  so Chunk replies draw from what the previous Tick's Snapshot left in the bucket (same steady
  state as "after Snapshots"). A reply is sent while the bucket is positive; the first `now` reply of
  a Tick may overdraw it.
- Implementation note (A): a `low` want for a Chunk whose Recipe has no terrain step is refused
  `unavailable` with TAE8959. Painted materials missing from `materialNames` are appended to the
  summary's names (up to 16).
- Implementation note (A): live ops go through `IOpenWorldChunks.Broadcast` as `EditOps{full:false}`
  to subscribed members.
- Implementation note (A): the connection answers wants outside any Room with
  `ChunkRefused{notOpenWorld}` itself; inside a Room the Room runs the §12.1 checks in order.

## Content pins, bandwidth, metrics, API

- Implementation note (A): `ContentPin(LevelInfo, CriticalRecipe?, LevelRevision, RecipeRevision)` is
  captured in `Room.Start` (off the Room thread); `RecipeRevision` is a 16-hex SHA-256 of the
  Recipe's critical steps (the Recipe source exposes no document revision). Every generation of the
  Room passes it as the new internal `CriticalChunkRequest.PinnedRecipe`, which `CriticalChunkRunner`
  runs instead of reading the document (one-line change in stream B's area). The in-flight sharing
  key does not include the pin. Level changes do not re-pin (Open World Rooms refuse them; Rooms on
  Levels generate once per Level anyway). Generator Version pins are not applied here: requests carry
  the Recipe's versions until stream B's pins exist.
- Implementation note (A): relevance tiers replace `InterestScope.Far`/`SendFar` with
  `Distance`/`Delayed` (`InterestScope` moved to its own file); the budget lives in
  `SendBudget` (`RoomMember.Budget`) with upper-estimate sizes from `WireSize`, charged once a
  Snapshot is enqueued. `toyart.realtime.bytes_sent` records these estimates.
- Implementation note (A): Open World metrics are in `ToyArtMetrics.OpenWorld.cs`, created lazily from
  the engine meter (no constructor change); `RecordOpenWorldEdit` and `RecordOpenWorldCompaction` are
  there for stream B. Log lines use the Rooms logger (`OpenWorldLog`), not a `ToyArtEngine.OpenWorld`
  category logger.
- Implementation note (A): `IOpenWorlds.ChunksAsync` merges stored Chunks (`ChunkReads.ListChunksAsync`:
  `edit_ops`, `critical_data`, `world_entities`, `edit_chunks` when present; state Evicted, no
  Generator Versions) with the running Room's published slots (`Room.PublishedSlots`, refreshed once
  per second or on a state change). A Level key whose Level is an Open World but that is not running
  answers its stored Chunks (possibly none). `GET /api/worlds/{worldId}/chunks` is mapped in
  `OpenWorldEndpoints` (one line in `ToyArtEngineHostingExtensions.cs`); stream B adds the upgrade route.
- Implementation note (A): the 8-client relevance test uses `RoomTestKit` fake connections and
  measures `ProtocolCodec.Encode` sizes instead of a `TestServer` WebSocket.

## Files outside stream A's list touched with small hooks

`Room.cs` (send budget in `SendSnapshots`), `Room.Critical.cs` (`CriticalWorld` → Open World view),
`Room.CriticalLoading.cs` (pinned Recipe on the home load), `Room.LevelLoading.cs` (pin capture,
empty start world), `Room.LevelFlow.cs` (TAE8958 refusal), `RoomMember.Authority.cs` (`InterestScope`
moved out), `RoomSettings.cs` (two lines), `Persistence/PersistenceStores.cs` (`LoadChunkAsync`),
`Persistence/DatabaseStores.cs`, `Persistence/PersistenceServices.cs` (`ChunkReads`),
`Generation/Critical/ICriticalDataProvider.cs` (`PinnedRecipe`), `Generation/Critical/Internal/CriticalChunkRunner.cs`
(one line), `Hosting/ToyArtEngineHostingExtensions.cs` (one line).
