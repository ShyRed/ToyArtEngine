# M13 implementation notes: stream D (engine, physics, render origin shift)

Deviations from and additions to [the M13 contract](../m13-runtime-api.md) made by stream D.
Folded into the contract's "Implementation notes" at integration.

## Recenter (§6.2)

- Implementation note (D): event names must be camelCase without dots (TAE1004), so the event the
  contract calls `engine.recentered` is registered by the engine Plugin as `recentered`
  (`Recentered`, payload `{ from, to, version }`).
- Implementation note (D): `engine.recenter` is ordered `before: ["input.latch"]` (the first
  `preTick` System of every Game; the engine Plugin registers before `net`). It checks the
  threshold itself before calling `recenterTarget`, so a Tick without a due Recenter calls and
  allocates nothing (and Games do not depend on stream C's function until a Recenter is due).
- Implementation note (D): `createGame` resolves `floatingOrigin` in `createEngineWiring`
  (`resolveFloatingOriginOptions`, TAE9024), so both Game kinds validate before anything exists.

## Physics (§6.2, §8.2, §8.4)

- Implementation note (D): `PhysicsStats` gains `streamedColliderMs`; `physicsStats(world)` returns
  the same object as `world.resource("physics").stats`. The time is measured around the body hooks
  (Rapier objects are built at the flush that adds the Components, not in `physics.sync`) for
  Entities carrying `streamedChunk` (read by name: physics imports only core) and published at the
  end of `physics.step`.
- Implementation note (D): `freezeBody` is `PhysicsBackend.setFrozen`: Rapier sleeps the body,
  zeroes its velocities and locks every axis; unfreezing restores the Axis Locks and wakes it.
- Implementation note (D): moving static colliders in a Floating Origin shift woke the bodies
  resting on them; the Rapier backend now puts bodies that slept before the shift back to sleep
  after the next step (the existing `createdAsleep` path), so sleep and contacts survive (tests at
  20 km and 1,000 km in `packages/physics/src/streaming_test.ts`).

## Open World path (§8)

- Implementation note (D): stream C's client classes were stubs in this stream's worktree. The
  engine reads them through `open_world_sources.ts` (`OpenWorldSources`: `client.chunks` read
  structurally from the realtime client, the `criticalData`/`chunkSummaries`/`editLayers`
  Resources by name, `ChunkStreamer`, `FrameBudget`, `recenterTarget`, `game.actions`,
  `loadBundle`); tests swap them with `useOpenWorldSources` and the stand-ins in
  `test_support.ts`/`test_streaming_fakes.ts`. At integration, an engine test against the real
  classes (and the net fake server's Open World support) should be added.
- Implementation note (D): activation also requires `client.chunks.info` (RoomJoined.openWorld);
  TAE9025 is logged once per Level load only while the connectivity is `offline` (not while
  connecting). The engine clamps the Level's rings to the radii the server enforces.
- Implementation note (D): while the Open World path runs, `engine.criticalContent` despawns its
  Level build once and marks the Level ready, so `game.critical.whenReady()` and the M12 hold do
  not wait; the Open World builds every Chunk, the home Chunk included. The stall hold covers
  Entities after they stood in a Chunk with colliders; an Entity that never did is left to the
  M12 spawn semantics.
- Implementation note (D): the builders in `critical/critical_build.ts` take a
  `CriticalBuildTarget` (the Level's `CriticalRuntime` or one Chunk's part) and
  `ChunkBuildOptions` (`prefix`, `streamed`, `colliders`); `buildCriticalColliders` builds an
  Open World Chunk's heightfield (from `editLayers.editedTerrain`), proxy colliders (collider-only
  Entities) and wall boxes. The Level path is unchanged.
- Implementation note (D): the content's `streamedChunk.detail` follows the built state
  (`render` ↔ `simulate`); `engine.kitColliders` passes only grids without `streamedChunk` or with
  `detail: "simulate"` and despawns the colliders of the others (Levels still pass the query's
  array: no allocation).
- Implementation note (D): Chunk Recipe Entities get no cosmetic overrides (the Level setting's
  seed only); the low terrain's Recipe is the Level Recipe's name (a summary carries none). A
  dressing rebuild after an Edit Layer change happens through the `rebuild` unit (content and
  colliders again); the generated dressing itself follows `criticalInput.revision` (stream E).
- Implementation note (D): `game.openWorld.teleport` moves `focus` (or the Player Character, M09
  rule) with the physics teleport, then the next streaming Frame calls `ChunkStreamer.teleport`.
- Implementation note (D): `OpenWorldStats.generation` reads `game.generation.stats().jobMs`
  defensively: a number (the last job) or `{ jobs, lastMs, maxMs }`; absent leaves zeros.
- Implementation note (D): the loading hint is mounted in the Overlay slot `bottom` with
  `role="status"` and toggles the `hidden` attribute; headless Games without a ui document show
  nothing (`stats().holding` still reports the hold).

## Bundles (§9)

- Implementation note (D): `game.assets.loadBundle` is added to the registry object itself
  (non-enumerable, identity kept; `GameBase.assets: AssetRegistry & GameAssetBundles`) with one
  `AssetLoadQueue` per registry. Per-Chunk bundles `"chunk:x,z"` are queued when full data arrives
  (`visible`, or `near` for low detail) and `fullContent` waits for them, but their Asset list is
  empty for now: the client Edit Layer store keeps no `place` ops' Prefabs and the Level's own
  dependencies load with the Level (`chunkBundleAssets` is the seam). Prefetch one ring ahead is
  not implemented for the same reason. A queue that throws counts the bundle as done (one
  warning), so a Chunk never stalls on assets.

## Render (§6.3)

- Implementation note (D): meshes, skinned meshes, instanced and static batches, lights and the
  shadow camera, blob shadows, debug draw and the editor's views already placed themselves from
  the `floatingOrigin` every Frame. The change is particles: their ring records now hold
  positions relative to the Floating Origin and shift by (old − new) on a Recenter (float32 kept
  centimetres only near the World origin). There are no trail or decal renderers in the backend
  yet. Static Batch merges still hold World-space vertices (re-placed correctly, but float32 far
  out); merging relative to the Chunk origin is a follow-up for stream E/integration.
- Implementation note (D): `recenter_render_test.ts` checks `placeObject` (meshes, lights),
  particles and debug lines; Static Batch, editor gizmo and water checks need the GPU harness or
  stream E's water and are left to `large_coords.e2e.ts`.

## Files outside stream D's list

- `apps/sandbox/src/hello_level_test.ts` and `packages/engine/src/create_game_test.ts`: the
  printed schedule tables gain `engine.recenter`, `engine.openWorldHold` and
  `engine.openWorldStreaming` (the System column widens to the longest name).
- `schemas/engine-catalog.json`: regenerated (`deno task catalog`).
