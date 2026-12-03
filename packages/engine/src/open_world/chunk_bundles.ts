/**
 * Asset bundles per Open World Chunk (M13 §9, AST-11): one bundle `"chunk:x,z"` per Chunk with the
 * Prefabs of its `place` ops (the `editPlaced` Entities standing in it) and, for the home Chunk,
 * the current Level (so its dependencies). Queued once the Chunk has full data (`visible` for render
 * and simulate, `near` for low detail) and re-queued when its Edit Layer changes the Prefab list;
 * Chunks one ring beyond `render`, ahead of the focus's motion, get `prefetch`. `fullContent` waits
 * for the bundle (its unit is skipped, not blocked); a bundle that fails to queue counts as done,
 * so a Chunk never stalls on assets. A Chunk that unloads, or is forgotten, releases its bundle.
 *
 * Internal module.
 *
 * @module
 */

import type { AssetBundle, AssetId, AssetPriority } from "@toyart/assets";
import { getLogger, type World } from "@toyart/core";
import { CHUNK_SIZE_M } from "@toyart/world";
import { type ChunkRecord, type OpenWorldRuntime } from "./open_world_runtime.ts";
import { openWorldSourcesOf } from "./open_world_sources.ts";

const PRIORITY_RANK: Readonly<Record<AssetPriority, number>> = { visible: 0, near: 1, prefetch: 2 };

/** The bundle id of a Chunk. */
export function chunkBundleId(record: ChunkRecord): string {
  return `chunk:${record.id}`;
}

/**
 * The Asset IDs of a Chunk's bundle, sorted: the Prefabs of the `editPlaced` Entities whose
 * position lies in the Chunk, plus the current Level for the home Chunk.
 */
export function chunkBundleAssets(
  world: World,
  runtime: OpenWorldRuntime,
  record: ChunkRecord,
): string[] {
  const assets = new Set<string>();
  if (record.key.x === runtime.home.x && record.key.z === runtime.home.z) {
    const level = world.resource("level").currentId;
    if (level !== null && level !== undefined) assets.add(level);
  }
  if (world.registry.component("editPlaced") !== undefined) {
    const placed = world.query({ with: ["editPlaced", "prefabInstance", "transform"] }).entities;
    const minX = record.key.x * CHUNK_SIZE_M, minZ = record.key.z * CHUNK_SIZE_M;
    for (let i = 0; i < placed.length; i++) {
      const entity = placed[i];
      const { x, z } = entity.transform.position;
      if (x < minX || x >= minX + CHUNK_SIZE_M || z < minZ || z >= minZ + CHUNK_SIZE_M) continue;
      if (entity.prefabInstance.path === "") assets.add(entity.prefabInstance.prefab);
    }
  }
  return [...assets].sort();
}

/** The priority the record's bundle needs now, or null (no bundle wanted). */
function wantedPriority(runtime: OpenWorldRuntime, record: ChunkRecord): AssetPriority | null {
  if (record.desired === "unloaded") return null;
  if (record.data === "full") return record.desired === "lowDetail" ? "near" : "visible";
  return isAhead(runtime, record) ? "prefetch" : null;
}

/** True for a low-detail Chunk one ring beyond `render` in the focus's direction of motion. */
export function isAhead(runtime: OpenWorldRuntime, record: ChunkRecord): boolean {
  const motion = runtime.motion;
  if (record.desired !== "lowDetail" || (motion.x === 0 && motion.z === 0)) return false;
  const center = runtime.streamer?.center ?? runtime.home;
  const dx = record.key.x - center.x, dz = record.key.z - center.z;
  if (Math.max(Math.abs(dx), Math.abs(dz)) !== runtime.rings.render + 1) return false;
  // Within 60 degrees of the motion (motion is a unit vector).
  return dx * motion.x + dz * motion.z >= 0.5 * Math.hypot(dx, dz);
}

let warned = false;

/**
 * Step 2 of the streaming Frame for one record: queues, raises, re-queues or releases its bundle.
 * Cheap (no allocation) when nothing changed.
 */
export function updateChunkBundle(
  world: World,
  runtime: OpenWorldRuntime,
  record: ChunkRecord,
  layerVersion: number,
): void {
  const priority = wantedPriority(runtime, record);
  if (priority === null) {
    if (record.bundle !== null && record.data !== "full") releaseChunkBundle(world, record);
    if (record.bundle === null && record.data === "full") record.bundleDone = true;
    return;
  }
  const held = record.bundleAssets !== null;
  if (held && record.bundleLayerVersion === layerVersion) {
    if (PRIORITY_RANK[priority] < PRIORITY_RANK[record.bundlePriority!]) {
      queue(world, record, record.bundleAssets!, priority); // the same id: the queue raises it
    }
    return;
  }
  record.bundleLayerVersion = layerVersion;
  const assets = chunkBundleAssets(world, runtime, record);
  const key = assets.join("\n");
  if (held && key === record.bundleAssets!.join("\n")) {
    if (PRIORITY_RANK[priority] < PRIORITY_RANK[record.bundlePriority!]) {
      queue(world, record, record.bundleAssets!, priority);
    }
    return;
  }
  if (held) openWorldSourcesOf(world).releaseBundle(world, chunkBundleId(record));
  queue(world, record, assets, priority);
}

/** Loads (or raises) the record's bundle. */
function queue(world: World, record: ChunkRecord, assets: string[], priority: AssetPriority): void {
  const bundle: AssetBundle = { id: chunkBundleId(record), assets: assets as AssetId[] };
  record.bundleAssets = assets;
  record.bundlePriority = priority;
  try {
    const handle = openWorldSourcesOf(world).loadBundle(world, bundle, priority);
    if (handle === record.bundle && handle !== null) return; // raised: same handle, same state
    record.bundle = handle;
    if (
      handle === null || handle.progress.loaded + handle.progress.failed >= handle.progress.total
    ) {
      record.bundleDone = true;
      return;
    }
    record.bundleDone = false;
    handle.done.then(
      () => (record.bundle === handle) && (record.bundleDone = true),
      () => (record.bundle === handle) && (record.bundleDone = true),
    );
  } catch (error) {
    record.bundleDone = true;
    if (!warned) {
      warned = true;
      getLogger("engine").warn(
        `The Open World could not queue Chunk bundles: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

/** Releases the record's bundle (unload, forget, deactivation) and resets its bundle state. */
export function releaseChunkBundle(world: World, record: ChunkRecord): void {
  if (record.bundleAssets !== null) {
    openWorldSourcesOf(world).releaseBundle(world, chunkBundleId(record));
  }
  record.bundle = null;
  record.bundleDone = false;
  record.bundleAssets = null;
  record.bundlePriority = null;
  record.bundleLayerVersion = -1;
}
