/**
 * The activation units of one Open World Chunk (M13 §8.2, WLD-11), each a few hundred microseconds:
 *
 * | Unit            | Does                                                                               |
 * | --------------- | ---------------------------------------------------------------------------------- |
 * | `lowTerrain`    | one Recipe Entity with `criticalInput{ detail: "low" }` (summary, or full data)    |
 * | `fullContent`   | the M12 builders without colliders, plus the Edit Layer's Kit Grids               |
 * | `colliders`     | edited heightfield, proxy colliders, wall boxes; Kit Grids switch to "simulate"   |
 * | `dropColliders` | removes them and freezes the Chunk's bodies (§8.4)                                 |
 * | `dropContent`   | despawns the full content                                                          |
 * | `unload`        | despawns everything                                                                |
 * | `rebuild`       | new Critical Data: content again, and colliders in the same unit when built       |
 * | `relayer`       | a new Edit Layer version: Kit Grids updated in place, colliders in the same unit  |
 *
 * {@link nextUnit} picks at most one unit per Chunk and Frame; the streaming step runs them under
 * the Frame budget. `rebuild` and `relayer` swap the colliders inside one unit, so no physics Tick
 * of a simulate Chunk ever runs without them (its bodies stay awake on solid ground). Every Entity
 * is named `"chunk x,z <kind>"` and carries `streamedChunk`.
 *
 * Loads with the generation code. Internal module.
 *
 * @module
 */

import { type CriticalChunk, findOutput, type Logger, type World } from "@toyart/core";
import { recipesOf } from "@toyart/procgen";
import { sortKitCells } from "@toyart/procgen/generators";
import {
  buildCriticalColliders,
  buildCriticalEntities,
  type ChunkBuildOptions,
  chunkEntityPrefix,
  spawn,
} from "../critical/critical_build.ts";
import {
  clearChunkEntities,
  despawnContent,
  despawnPart,
  freezeChunkBodies,
  setContentDetail,
  unfreezeChunkBodies,
} from "./chunk_entities.ts";
import { releaseChunkBundle } from "./chunk_bundles.ts";
import { CHUNK_STATE_RANK, type ChunkRecord, type OpenWorldRuntime } from "./open_world_runtime.ts";
import type { EditLayersView, SummariesView } from "./open_world_sources.ts";

/** A unit's name. */
export type ChunkUnit =
  | "lowTerrain"
  | "fullContent"
  | "colliders"
  | "dropColliders"
  | "dropContent"
  | "unload"
  | "rebuild"
  | "relayer";

/** What the units read this Frame. */
export interface ChunkUnitInputs {
  readonly world: World;
  readonly runtime: OpenWorldRuntime;
  readonly full: CriticalChunk | null;
  readonly summaries: SummariesView | null;
  readonly layers: EditLayersView | null;
  /** The Level Recipe setting: its name dresses low terrain; its seed every Chunk. */
  readonly recipe: { readonly name: string; readonly seed: number } | null;
  readonly log: Logger;
}

/** The unit due for the record this Frame, or null. `collidersAllowed`: none ran yet. */
export function nextUnit(
  record: ChunkRecord,
  inputs: ChunkUnitInputs,
  collidersAllowed: boolean,
): ChunkUnit | null {
  const desired = CHUNK_STATE_RANK[record.desired];
  const hasContent = record.contentData !== null;
  if (desired === 0) {
    return hasContent || record.collidersBuilt || record.lowSummary !== null ? "unload" : null;
  }
  if (record.collidersBuilt && desired < CHUNK_STATE_RANK.simulate) return "dropColliders";
  if (hasContent && desired < CHUNK_STATE_RANK.render) return "dropContent";
  if (hasContent && inputs.full !== null) {
    if (inputs.full !== record.contentData) return "rebuild";
    const layerVersion = inputs.layers?.get(record.key)?.version ?? -1;
    if (
      layerVersion !== record.contentLayerVersion ||
      (record.collidersBuilt && layerVersion !== record.collidersLayerVersion)
    ) return "relayer";
  }
  if (!hasContent && desired >= CHUNK_STATE_RANK.render && inputs.full !== null) {
    return record.bundleDone ? "fullContent" : null; // skipped, not blocked (§9)
  }
  if (
    hasContent && !record.collidersBuilt && desired === CHUNK_STATE_RANK.simulate &&
    collidersAllowed
  ) return "colliders";
  if (!hasContent) {
    const summary = inputs.summaries?.get(record.key) ?? null;
    const source = summary ?? inputs.full;
    if (source !== null && source !== record.lowSummary) return "lowTerrain";
  }
  return null;
}

/** Runs one unit. */
export function runUnit(unit: ChunkUnit, record: ChunkRecord, inputs: ChunkUnitInputs): void {
  const { world, runtime } = inputs;
  switch (unit) {
    case "unload":
      clearChunkEntities(world, record);
      releaseChunkBundle(world, record);
      return;
    case "dropColliders":
      despawnPart(world, record.colliders);
      record.collidersBuilt = false;
      record.collidersLayerVersion = -1;
      setContentDetail(record, "render");
      freezeChunkBodies(world, runtime, record);
      return;
    case "dropContent":
      despawnContent(world, record);
      record.contentData = null;
      record.contentLayerVersion = -1;
      record.lowSummary = null; // the low terrain comes back from the summary or the full data
      return;
    case "rebuild": {
      // Colliders built means the Chunk simulates (`dropColliders` comes first otherwise).
      const simulating = record.collidersBuilt;
      despawnContent(world, record);
      record.contentData = null;
      buildContent(record, inputs);
      if (simulating) swapColliders(record, inputs);
      return;
    }
    case "relayer":
      // The Recipe Entity re-dresses on its own (render reads the layer version); the Kit Grids
      // change in place, so `engine.kitColliders` swaps their boxes without a gap.
      syncKitGrids(record, inputs);
      if (record.collidersBuilt) swapColliders(record, inputs);
      return;
    case "fullContent":
      despawnPart(world, record.low);
      record.lowSummary = null;
      buildContent(record, inputs);
      return;
    case "colliders":
      buildColliders(record, inputs);
      unfreezeChunkBodies(world, runtime, record);
      return;
    case "lowTerrain":
      buildLowTerrain(record, inputs);
      return;
  }
}

function optionsOf(record: ChunkRecord, detail: "low" | "render" | "simulate"): ChunkBuildOptions {
  return {
    prefix: chunkEntityPrefix(record.key.x, record.key.z),
    streamed: { x: record.key.x, z: record.key.z, detail },
    colliders: false,
  };
}

/** The `fullContent` unit (also the content half of `rebuild`). */
function buildContent(record: ChunkRecord, inputs: ChunkUnitInputs): void {
  const data = inputs.full!;
  const recipe = data.recipe !== "" && recipesOf(inputs.world).has(data.recipe)
    ? data.recipe
    : null;
  const seed = inputs.recipe?.seed ?? 0;
  const options = optionsOf(record, "render");
  buildCriticalEntities(
    inputs.world,
    record.content,
    data,
    {
      recipe,
      seed,
      cosmetic: {},
    },
    inputs.log,
    options,
  );
  syncKitGrids(record, inputs);
  record.contentData = data;
  record.revision = data.revision;
}

/**
 * Brings the Chunk's Kit Grids to its Edit Layer (also the Kit Grid half of `fullContent`): a grid
 * whose cells changed is updated in place, new keys spawn a grid, emptied keys despawn theirs.
 */
function syncKitGrids(record: ChunkRecord, inputs: ChunkUnitInputs): void {
  const layer = inputs.layers?.get(record.key) ?? null;
  const seed = inputs.recipe?.seed ?? 0;
  const detail = record.collidersBuilt ? "simulate" : "render";
  const seen = new Set<string>();
  if (layer !== null) {
    for (const [key, cells] of layer.kitCells) {
      if (cells.length === 0) continue;
      seen.add(key);
      const sorted = sortKitCells(cells.map((cell) => ({ ...cell })));
      const existing = record.kitGridByKey.get(key);
      if (existing?.kitGrid !== undefined) {
        existing.kitGrid.cells = sorted as typeof existing.kitGrid.cells;
        continue;
      }
      const [kit, cellMm, layerMm] = key.split("|");
      const cellSize = Number(cellMm) / 1000;
      const options = optionsOf(record, detail);
      record.kitGridByKey.set(
        key,
        spawn(inputs.world, record.kitGrids, options, "kitGrid", {
          transform: {
            position: {
              x: record.key.x * 64 + cellSize / 2,
              y: 0,
              z: record.key.z * 64 + cellSize / 2,
            },
          },
          kitGrid: {
            kit,
            plane: "xz",
            cellSize,
            layerHeight: Number(layerMm) / 1000,
            seed,
            cells: sorted,
          },
        }),
      );
    }
  }
  for (const [key, entity] of record.kitGridByKey) {
    if (seen.has(key)) continue;
    record.kitGridByKey.delete(key);
    if (inputs.world.get(entity.id) === entity) inputs.world.despawn(entity);
    const index = record.kitGrids.entities.indexOf(entity);
    if (index >= 0) record.kitGrids.entities.splice(index, 1);
  }
  record.contentLayerVersion = layer?.version ?? -1;
}

/** Replaces built colliders inside one unit (no Tick runs between the despawn and the build). */
function swapColliders(record: ChunkRecord, inputs: ChunkUnitInputs): void {
  despawnPart(inputs.world, record.colliders);
  buildColliders(record, inputs);
}

/** The `colliders` unit: from the edited terrain (§7.2 `editedTerrain`). */
function buildColliders(record: ChunkRecord, inputs: ChunkUnitInputs): void {
  const data = record.contentData!;
  const terrain = findOutput(data, "terrain")?.data ?? null;
  const layer = inputs.layers?.get(record.key) ?? null;
  const edited = terrain !== null && layer !== null && inputs.layers !== null
    ? inputs.layers.editedTerrain(record.key, terrain)
    : terrain;
  buildCriticalColliders(
    inputs.world,
    record.colliders,
    data,
    edited,
    optionsOf(record, "simulate"),
  );
  record.collidersBuilt = true;
  record.collidersLayerVersion = layer?.version ?? -1;
  setContentDetail(record, "simulate");
}

/** The `lowTerrain` unit: the Level Recipe's dressing from the summary (or the full data). */
function buildLowTerrain(record: ChunkRecord, inputs: ChunkUnitInputs): void {
  despawnPart(inputs.world, record.low);
  const summary = inputs.summaries?.get(record.key) ?? null;
  const source = summary ?? inputs.full!;
  record.lowSummary = source;
  const recipe = summary === null ? inputs.full!.recipe : inputs.recipe?.name ?? "";
  if (recipe === "" || !recipesOf(inputs.world).has(recipe)) return;
  spawn(inputs.world, record.low, optionsOf(record, "low"), "lowTerrain", {
    transform: { position: { x: record.key.x * 64 + 32, y: 0, z: record.key.z * 64 + 32 } },
    recipe: { recipe, seed: inputs.recipe?.seed ?? 0, size: { x: 64, y: 64 }, avoid: "none" },
    criticalInput: {
      chunkX: record.key.x,
      chunkZ: record.key.z,
      revision: source.revision,
      detail: "low",
    },
  });
}
