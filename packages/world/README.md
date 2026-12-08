# @toyart/world

Levels, Prefabs, entity documents with Stable IDs, Chunk Keys and World Dumps: the code that turns
Data Documents into Entities and back (WLD-01, 02, 03, 04, 05, 08, 12, 14, 15; CORE-12; DEV-16).
The binding API contract is
[docs/architecture/m04-runtime-api.md §5–§9](../../docs/architecture/m04-runtime-api.md#5-entity-documents-references-purposes-and-the-world-dump-toyartworld-wld-04-core-12-dev-16).

Status: M04, with the M08 editor seams
([docs/architecture/m08-runtime-api.md](../../docs/architecture/m08-runtime-api.md) §4.4, §5.1,
§11, §12.3, §13). Code Levels (`defineLevel`, moved here from `@toyart/engine` with the same
signature) and Level documents (`level` v3) with loading, Level requests that hold Ticks while a
Level loads, Level Scripts, Spawn Points, Level Portals, saving and hot apply; Prefabs with
instances, overrides, variants and nesting, spawned by name and saved from the World; entity
documents with Stable ID references, three serialization purposes and the World Dump; document
diffs and three-way merges; persistence flags; Chunk Keys shared with C#. M16 adds the pure navigation code (Walkable Grids, Nav Maps,
`findPath`).

## Responsibilities

- **Level documents** (`levelFormat`, `level.*` Assets): `settings` (Perspective, style, transition,
  reserved `recipe`; from v3 also `bounds`, `killPlaneY`, `cameraRig`, `music` and `spawnPoint`),
  `chunk`, `script` (a Level Script name), a complete `componentVersions` and `entities` with a
  required single-segment `"id"` each. The `formatVersion` 1 shape (the M01–M03 `LevelDefinition`
  data) migrates to 2 with zero dropped fields (`testdata/level-v1.level.json`); 2 → 3 changes only
  the version (`testdata/level-v2.level.json`).
- **Level settings at run time** (postTick System `world.levelSettings`): an `atSpawnPoint` Entity
  below `killPlaneY` is moved to the Level's spawn point and `levelFellOut { entity, spawnPoint }` is
  emitted (teleport physics bodies from a reader; world does not import physics); `cameraRig` is
  written into cameras whose `rig` is "auto" and `bounds` into cameras without bounds, both undone
  when the Level changes; `spawnPoint` is the default Spawn Point of loads that name none.
- **Loading without the Level Script** (M08 editor): `loadLevel(world, level, spawnPoint, { script:
  false })` and `level.request(source, { script: false })` skip the script; `runLevelScript(world)`
  runs it later, once, and places the `atSpawnPoint` Entities it spawned.
- **Loading** (the `level` Resource, `LevelControl`): `game.loadLevel` and `level.request` take a
  `LevelDefinition`, a `LevelDocument` or a Level Asset ID. By Asset ID the Level and every
  transitive dependency preload first; the switch runs at a Tick boundary, and Ticks are held
  (`time.hold("level:<id>")`) from the end of the fade-out until it, so the switch Tick never depends
  on load time (ADR 0050). Headless code uses `game.stepAsync`; `game.step()` throws TAE7305 there.
  A Level load acquires the new Level's Assets before releasing the old ones, so shared Assets stay.
- **Level Scripts** (Resource `levelScripts`): setup functions registered by name (from the Project
  Definition or `createGame({ levelScripts })`) that a Level document names in `script`; they run after
  the Level's Entities spawn. An unknown name fails before the switch (TAE7303).
- **Spawn Points and Level Portals.** `spawnPoint { name }` places every Entity carrying the marker
  `atSpawnPoint` (world never reads input Components); `levelPortal` (a sensor; `level` Asset Link or
  `codeLevel` name, `spawnPoint`, `transition` cut or Tick-counted fade, `enabled`) requests its Level
  when an `atSpawnPoint` Entity enters it (engine glue `engine.levelPortals`).
- **Prefabs** (`prefabFormat`, `prefab.*` Assets, Resource `prefabs`, ADR 0044): `entities[0]` is the
  root. Instances (`"$prefab"`) patch the root with their own Component keys and children through
  `"$overrides"`; `null` removes a Component. Variants (`"base"`) patch base entities by id and add
  entities with `"$add": true`. Nesting up to 8 levels (cycles TAE7403, expansion limit TAE7409);
  precedence base → variant chain → enclosing overrides → instance. Children get the Stable IDs
  `<instance id>/<path>` and `prefabInstance { prefab, path }`. A missing Prefab spawns a placeholder
  Entity (TAE7308). `spawnPrefab(world, "prefab.gear", { id, at, rotation, patch, overrides })` spawns
  a loaded Prefab by name.
- **Entity documents** (ADR 0043). `spawnEntityDocuments` spawns entries in two passes (references
  checked first, TAE7206 lists every unresolved path); `serializeEntities` writes the purposes
  `authored` (compact, never runtime state), `save` (persisted Components, `persistence.save`) and
  `dump` (everything). References are Stable IDs, `"~<n>"` Local References (Saves, dumps) or `"/<id>"`
  (absolute, inside Prefabs).
- **Saving and hot apply.** `levelDocumentFromWorld(world, { base, removeMissing? })` merges the live
  World onto the loaded document, so load → save reproduces the file's canonical form.
  `diffResolvedLevels` / `applyLevelDiff` apply a changed document by Stable ID at a Tick boundary:
  changed Components are replaced, new IDs spawn, vanished IDs despawn, untouched Components keep
  their runtime state, and `atSpawnPoint` Entities keep their runtime `transform`.
- **World Dump** (DEV-16): `dumpWorld(world, options)` returns a `worldDump` document (non-finite
  numbers spelled as strings, `-0` paths in `negativeZero`); `loadWorldDump` spawns it back;
  `restoreWorldDump` despawns everything first. `equalWorldDumps(a, b)` compares two dumps by
  Stable ID (uid-less Entities by dump order, references by target; `tick` and `purpose` ignored)
  and `describeWorldDumpDifferences` names the differences: the editor's exact restore and undo.
- **Editor helpers** (M08): `allocateStableId(world, base, reserved?)` (`toy-crate-3`);
  `prefabDocumentFromWorld(world, rootUid, { base, name })` writes an Entity tree as a Prefab (a
  variant base gives patches and `$add` entries); `instanceOverrides(world, uid)` and
  `applyOverridesToPrefab(prefab, overrides)` read and apply an instance's overrides;
  `diffDocuments(before, after)` lists changes by entry id and path and `mergeDocuments(base, ours,
  theirs)` merges three-way (conflicts keep ours).
- **Persistence flags** (WLD-15): `persistence { save, replicate, editorOnly }`; `editorOnly` entries
  stay in the document but are not spawned, `replicate` is carried for M09.
- **Chunk Keys** (ADR 0048): `chunkKeyOf(p, out?)`, `chunkKeyId` (packed safe integer shared with C#
  `ChunkKey`), `chunkKeyFromId`, `chunkOrigin`, `chunkCenter`, `chunkContains`, `chunkNeighborhood`,
  `chunkDistance`, `CHUNK_SIZE_M = 64`, range ±2^25 Chunks (TAE7501). A Level is one Chunk by its
  `chunk` field (`levelChunkKey`), whatever its size; test vectors in `schemas/fixtures/chunk-keys.json`.
- **Schemas.** `levelJsonSchema`, `prefabJsonSchema`, `worldDumpJsonSchema` and `componentJsonSchema`
  build the JSON Schemas `deno task codegen` writes under `schemas/` and every `content/schemas/`.

```ts
import { formatDocument, levelDocumentFromWorld, spawnPrefab } from "@toyart/engine";

// In a Tick System: a gear at the crate, with a Stable ID so a save writes it back.
spawnPrefab(world, "prefab.gear", { id: "bonus-gear", at: { x: 2, y: 0.5, z: -1 } });

// Outside phases (a Deno tool or test): save the current Level after an edit.
const level = game.world.resource("level");
const doc = levelDocumentFromWorld(game.world, { base: level.document! });
await Deno.writeTextFile("content/levels/assets-demo.level.json", formatDocument(doc));
```

## Spatial index (M10, WLD-13)

```ts
const index = world.resource("spatialIndex"); // kept up to date by world.spatialIndex (postTick)
const close = index.near(player.transform.position, 2, scratch); // nearest first, exact distance
const inChunk = index.inChunk({ x: 0, z: 0 });
```

- `SpatialIndex` keeps Entities by position on a horizontal grid of cells (default 8 m, TUNED) and
  by Chunk: `set` (insert or move; TAE7501 outside the Chunk Key range), `delete`, `retainWhere`,
  `near(position, radius, out?)` (exact 3D distance, nearest first), `inChunk(key, out?)`, `get`,
  `has`, `size`. Moving within known cells and Chunks allocates nothing.
- The Resource `spatialIndex` holds every root Entity (no `parent`) with `networked` or `netEntity`
  (by name: world does not import net); the postTick System `world.spatialIndex` (after
  `physicsWriteback`) updates it and drops Entities that lost them or despawned. A Game without
  those Components has an empty index. An alloc gate in `deno task test:alloc` covers the System.

## Must NOT

- Import `@toyart/physics`, `@toyart/render` or `@toyart/engine`: physics, render and the
  Perspective are reached by Resource name (`world.resource("physics")`).
- Import three.js or Rapier.
- Generate Critical Data (it receives it from the server through `@toyart/net`, M12) or open network
  connections.
- Auto-generate Stable IDs for entries without one (TAE7301); the editor allocates them explicitly
  with `allocateStableId`.

## Open Worlds (M13)

Guide: [docs/open-worlds.md](../../docs/open-worlds.md).

- **Level format v5.** `settings.openWorld = { rings, bounds, seaLevel } | null` makes a Level an
  Open World (ADR 0086). `readOpenWorldSetting(level)` fills the defaults
  (`DEFAULT_STREAMING_RINGS` 1 / 3 / 6, unbounded, no sea) and fails with TAE7503 for bad radii or
  bounds, a non-finite sea level, a home Chunk outside the bounds or a missing `settings.recipe`.
  `level_v4_to_v5.ts` migrates (no data change).
- **Streaming Rings** (`src/streaming/`). `RingCenter` follows the Player's Chunk with
  `RING_HYSTERESIS_M` (16 m); `ChunkStreamer.update(position, out)` writes the state changes of
  every Chunk (`ChunkState`: `unloaded`, `lowDetail`, `render`, `simulate`, Chebyshev distance,
  nothing outside `bounds`) into reused transition objects, upgrades first and nearest first,
  without allocating in the steady state; `teleport` resets the centre; since M18
  `setRings(rings, out)` changes the radii around the unchanged centre (upgrades, then downgrades,
  each by distance), which the engine calls when a Quality switch changes the Quality's
  `openWorldRings` (`low`: render 2, low detail 4); `clampToBounds` keeps a
  position 0.5 m inside the bounds. `FrameBudget` times activation units against
  `STREAMING_FRAME_BUDGET_MS` (2 ms, PERF-10) and reports `FrameBudgetStats`.
- **Floating Origin helpers** (`src/origin/`). `recenterTarget(origin, focus, options)` returns
  the focus rounded to the 1024 m tile (`FLOATING_ORIGIN_TILE_M` from `@toyart/core`) once it is
  more than 1000 m away in x or z, else null; `toLocalPosition` / `toWorldPosition` convert between
  World Positions and render and physics space. The engine's `engine.recenter` System uses them.

## Navigation: Walkable Grids, Nav Maps and pathfinding (M16, WLD-16)

Contract: [docs/architecture/m16-runtime-api.md](../../docs/architecture/m16-runtime-api.md) §10.2
(ADR 0105). Pure code in `src/nav/`, without three.js or physics, and not imported by anything
eager.

- `createWalkableGrid({ originX, originZ, width, depth, cellSize, fill })` makes a Walkable Grid
  (row-major cells, 0 blocked, 1 walkable). `walkableGridFromCritical(data, chunk)` builds one
  from the Walkable Data of a Chunk (`walkable@1`).
- `createNavMap()` holds grids by key (`add`, `remove`, `isWalkable`, `version`); every grid of
  one map has the same cell size (TAE7601).
- `findPath(map, from, to, out, { maxNodes })` runs 8-neighbour A* across grids with a node cap
  (`NAV_DEFAULTS.maxNodes` 4096), smooths the cell path by line of sight and writes World Position
  waypoints into `out`. It returns `"found"`, `"partial"` (ends at the reachable cell nearest the
  goal), `"blocked"` or `"noData"`.
- The Gameplay Kit's `navMap` Resource is a Nav Map that `kitNav` fills from `game.critical`
  ([docs/gameplay-kit.md](../../docs/gameplay-kit.md#walkable-data-and-pathfinding)).

## Implicit Components (M21)

Some engine hooks add a Component with its defaults to every Entity of a kind (the default
`grassBender` of every Character with a Character Controller, M21 §12.1). That Component is not
authored content, so `registerImplicitComponent(world, name, appliesTo)` (returns its removal)
declares it: Level and Prefab saves (`levelDocumentFromWorld`, `prefabDocumentFromWorld`) leave
`name` out of an Entity that `appliesTo` (`ImplicitComponentFilter`) accepts while every field
holds its default, so load → save keeps authored Levels unchanged. A changed value is saved as
usual.

## Later milestones

- Entity removal in Prefab Variants (a format change); impostors for far Chunks.

## Dependencies

- `@toyart/core`
- `@toyart/assets`
- `@toyart/style`
