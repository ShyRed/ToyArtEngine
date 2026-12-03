# M13 implementation notes: stream C (client data)

Deviations from and additions to [the M13 contract](../m13-runtime-api.md) made by stream C.
Folded into the contract's "Implementation notes" at integration.

## `@toyart/world` streaming and origin

- Implementation note (C): `ChunkStreamer` keeps no per-Chunk table: the desired state is a pure
  function of the ring centre and the bounds, so a centre move compares the rings around the old and
  the new centre. Downgrades are ordered to `render`, then `lowDetail`, then `unloaded`, each by
  distance from the old centre. `stateOf` before the first `update`/`teleport` is `"unloaded"`;
  `center` is (0, 0) until then.
- Implementation note (C): `RingCenter` gains `placed`; its `key` is one object updated in place.
- Implementation note (C): `FrameBudget` counts a Frame's work as carried time plus the larger of
  the recorded units and the clock since `begin`, so a caller that forgets `spend` still stops. A
  Frame is over budget when `spend` records a unit after carried + spent reached the budget. Extra
  exports: `FRAME_BUDGET_WINDOW` (600) and the getter `budgetMs`. `stats` is one object updated in
  place; the p95 is computed lazily (nearest rank) without allocating.
- Implementation note (C): `@toyart/world` exports `floatingOriginProblems(options)` and
  `DEFAULT_RECENTER_THRESHOLD_M`; stream D turns the problems into TAE9024. `recenterTarget` throws
  a plain `RangeError` for invalid options (no world error code exists for them).
- Implementation note (C): new PERF-05 gate `packages/world/src/streaming/streaming_alloc_test.ts`
  (added to `test:alloc` in the root `deno.json`, one-line change).

## `@toyart/net` Open World

- Implementation note (C): `RealtimeChunks.request`/`release` only queue; `flush()` sends one
  `ChunkRequest` (and one `ChunkRelease`). The engine (stream D) calls `client.chunks.flush()` once
  per Frame; a fallback timer (`CHUNK_FLUSH_FALLBACK_MS`, 50 ms) flushes for clients without
  Frames. Dedup rules: a want queued with the same detail merges ("now" wins), a different detail
  replaces it, one outstanding with the same detail is skipped, a want for an answered Chunk is
  sent again (the server answers only what changed). A `full` want is answered by its first
  `ChunkEdits`, a `low` want by `ChunkSummary`, either by `ChunkRefused`.
- Implementation note (C): additions to `RealtimeChunks`: `flush()`, `queued`, `isRefused(key)`,
  `clearRefused()` (the engine calls it when the ring centre moves; "refused until the ring centre
  moves" is the engine's call), the stores `summaries` and `editLayers`, and the internal
  `resync(key)`, `handle(message)` and `closed()`; constants `MAX_WANTS_PER_CHUNK_REQUEST`,
  `MAX_CHUNKS_PER_CHUNK_RELEASE`, `RELEASED_CHUNK_CACHE_SIZE` (64), `CHUNK_FLUSH_FALLBACK_MS`,
  `CHUNK_REFUSAL_LOG_INTERVAL_MS` (TAE8121 once per reason per 10 s). Its constructor takes a
  `RealtimeChunksContext`.
- Implementation note (C): `low` wants always send `knownRevision`/`knownEditSeq` 0 (a summary is
  always answered); `full` wants send `known()`.
- Implementation note (C): `withhold(key, true)` drops `CriticalData`, `ChunkSummary`,
  `ChunkEdits` and `ChunkRefused` of the Chunk before any other part of the client sees them (no
  `on` handler fires); the outstanding slot is freed. `withhold(key, false)` requests the Chunk
  again "now". Live `EditOps` are not withheld (they would only cause a gap and a resync).
- Implementation note (C): resubscribe: a resumed `Welcome` re-queues every wanted Chunk; a
  non-resumed `Welcome` keeps the wanted set, and a later `RoomJoined` with `openWorld` and the
  same `worldId` re-queues it (rejoin). Any other `RoomJoined`, `RoomLeft`, `LevelChange` and
  `close()` forget everything. M12 still clears `criticalData` on `RoomJoined`, so a rejoin sends
  known revision 0 (the server resends Critical Data); the Edit Layer seq survives.
- Implementation note (C): the released-Chunk LRU lives in `RealtimeChunks`; eviction deletes the
  Chunk's Critical Data (`CriticalChunkStore.delete(x, z)`, new), Edit Layer and summary.
- Implementation note (C): the `chunkSummaries` and `editLayers` Resources are registered by the
  `netSchema` Plugin (like `criticalData`) and hold views (`ChunkSummaryView`, `EditLayerView`)
  that the `net` Plugin attaches to `client.chunks.summaries`/`.editLayers`; `ResourceTypes` is
  augmented in `networked_component.ts`. The engine catalog was regenerated.
- Implementation note (C): `ChunkSummary` terrain decodes with the M12 `terrainField` through a
  lazy `import()` (`open_world/summary_decode.ts`), like `CriticalData`; tests await
  `loadSummaryDecoder()`.
- Implementation note (C): op application runs in `net.receive`: `replication_receive.ts` queues
  `ChunkEdits` next to `EditOps`; sequence checks are in `replication/chunk_edits_apply.ts` (split
  from `edit_ops_apply.ts`, DEV-06). Ops at or below `compactedThrough` may skip numbers; above it
  each op must be `max(lastSeq, compactedThrough) + 1`. A gap drops the op and that Chunk's later
  ops of the message. `ChunkEdits{reset}` despawns the `editPlaced` Entities whose position lies in
  that Chunk (unless re-placed). A reply with 4096 ops whose last seq is below `lastSeq` is treated
  as a non-final part. Live ops of a Chunk with no layer yet are skipped (debug log).
- Implementation note (C): in Rooms on Levels, `terrain` and `kitPiece` ops (no longer TAE8116)
  are applied to `editLayers` too; `EditOps{full}` clears the store first. No sequence checks.
- Implementation note (C): `ChunkEditLayer` values are the store's live objects (fields change in
  place, `version` increments); `kitCells` arrays are replaced copy-on-write. `editedTerrain`
  returns the input when the layer has no terrain edits or another sample count; painted material
  names missing from the terrain are appended (up to 256). `@toyart/net` exports `kitGridKey`.
- Implementation note (C): `RealtimeClient` gains `chunks`; `FakeRealtimeClient` (replication test
  support) has a real `RealtimeChunks` (`flush()` sends into `sent`) and `enterRoom(..., {
  openWorld })`.

## Fake server for Open World tests (for stream D)

`createFakeRealtimeServer()` (or the rig's `server`) has `openWorld: FakeOpenWorld`
(`packages/net/src/testing/fake_realtime_open_world.ts`):

- `openWorld.enableLevel(level, options)` makes every Room on that Level (also ones created later
  by create/quick join) an Open World Room; `openWorld.enable(room, options)` does it for one Room.
  `RoomJoined.openWorld` carries the info (defaults: home 0,0, rings 1/3/6, unbounded, slack 1,
  32 queued, 10 edits/s, canEdit; override with `options.info`), `RoomInfo.openWorld` is true, and
  the M10 full `EditOps` on join is not sent.
- Options: `height` (flat 65-sample terrain, default 0 m), `terrain(chunk)` (a `TerrainInput`),
  `outputs(chunk)` (extra `CriticalOutput`s after the terrain, from `critical_encode.ts`),
  `autoAnswer: false` (wants wait for `openWorld.answerPending()`).
- Answers: refusals `outOfBounds` (TAE8956), `outOfRange` beyond `lowDetailRadius + requestSlack`
  from the Player Character's Chunk (else the home Chunk; TAE8962), or any reason the test returns
  from `openWorld.refuse = (player, want) => reason | null`. `full`: `CriticalData` unless the
  known revision is current, then `ChunkEdits` (reset when `knownEditSeq < compactedThrough`), and
  a subscription. `low`: `ChunkSummary` (every 4th sample plus summed terrain deltas).
- `openWorld.addEditOp(room, opWithoutSeq)` assigns the Chunk's next seq and sends `EditOps` to its
  subscribers; `compact(room, chunk)`, `bumpRevision(room, chunk)`, `chunk(room, chunk)` (state),
  `subscribers(room, chunk)`, `pendingCount(room)`. `ChunkRelease` drops subscriptions and pending
  wants.

## `@toyart/assets` load queue

- Implementation note (C): `AssetLoadQueue` takes any `AssetLoadQueueRegistry` (`acquire`, `entry`,
  `dependencies` of `AssetRegistry`). Additions: `release(bundleId)` (cancels and releases the
  bundle's Assets no other bundle holds; finished bundles keep their Assets acquired until then),
  `progress()` over all held bundles (for `OpenWorldStats.assets`), `DEFAULT_ASSET_LOAD_CONCURRENCY`.
  Loading a bundle id that is still held returns its handle (raising its priority when higher).
  `cancel` lowers the bundle's `total` to the Assets already started or loaded, so `done` resolves
  once those settle. Dependencies load before the Asset that needs them.

## Files outside stream C's directories

- `deno.json` (`test:alloc` list), `schemas/engine-catalog.json` (regenerated).
- `packages/net/src/realtime/realtime_client.ts`, `realtime_types.ts` (`chunks`), `critical/
  critical_store.ts` (`delete`), `replication/replication_receive.ts`, `replication_state.ts`,
  `replication_plugin.ts`, `networked_component.ts`, `testing_fake_client.ts`,
  `testing/fake_realtime_server.ts`, `fake_realtime_room.ts` (all `@toyart/net`).

## Not done

- `open_world/realtime_chunks.ts` (400 lines) and the test-only
  `testing/fake_realtime_open_world.ts` (382) are above the ~300-line guideline; candidates for a
  split at integration (message handling of `RealtimeChunks` into its own module).
- No package README or `docs/` updates beyond this file (stream G owns docs).
