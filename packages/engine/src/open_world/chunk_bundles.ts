/**
 * Asset bundles per Open World Chunk (M13 §9, AST-11): one `AssetLoadQueue` per Game behind
 * `game.assets.loadBundle`, and one bundle `"chunk:x,z"` per Chunk, queued when its full data
 * arrives: `visible` for render and simulate Chunks, `near` for low-detail ones. Every Chunk's
 * bundle is empty for now ({@link chunkBundleAssets}): the Level's dependencies load with the
 * Level, nothing is prefetched ahead of the Player and bundles are not released. `fullContent`
 * waits for the bundle (its unit is skipped, not blocked); a bundle that fails to queue counts as
 * done, so a Chunk never stalls on assets.
 *
 * Internal module.
 *
 * @module
 */

import {
  type AssetBundle,
  AssetLoadQueue,
  type AssetPriority,
  type AssetRegistry,
  type BundleHandle,
  type BundleProgress,
} from "@toyart/assets";
import { getLogger, type World } from "@toyart/core";
import type { ChunkRecord, OpenWorldRuntime } from "./open_world_runtime.ts";
import { hasResource, openWorldSourcesOf } from "./open_world_sources.ts";

/** `game.assets.loadBundle` (§9): what the Game's asset queue adds to the registry. */
export interface GameAssetBundles {
  /** Loads a bundle's Assets and their dependencies with one queue per Game. */
  loadBundle(bundle: AssetBundle, priority: AssetPriority): BundleHandle;
}

const queues = new WeakMap<AssetRegistry, AssetLoadQueue>();
/** Progress of every bundle queued since the queue was last idle, per registry. */
const totals = new WeakMap<AssetRegistry, BundleProgress[]>();

/** The Game's asset queue over `registry` (created on first use). */
export function assetQueueOf(registry: AssetRegistry): AssetLoadQueue {
  let queue = queues.get(registry);
  if (queue === undefined) {
    queue = new AssetLoadQueue(registry);
    queues.set(registry, queue);
  }
  return queue;
}

/** Adds `loadBundle` to the Game's registry (`game.assets`), keeping the registry's identity. */
export function withAssetBundles(registry: AssetRegistry): AssetRegistry & GameAssetBundles {
  const target = registry as AssetRegistry & Partial<GameAssetBundles>;
  if (target.loadBundle === undefined) {
    Object.defineProperty(target, "loadBundle", {
      enumerable: false,
      value: (bundle: AssetBundle, priority: AssetPriority): BundleHandle => {
        const handle = assetQueueOf(registry).load(bundle, priority);
        let list = totals.get(registry);
        if (list === undefined) totals.set(registry, list = []);
        list.push(handle.progress);
        return handle;
      },
    });
  }
  return target as AssetRegistry & GameAssetBundles;
}

/** Progress summed over every bundle queued since the queue was last idle. */
export function bundleTotals(world: World): BundleProgress {
  const sum = { loaded: 0, failed: 0, total: 0, bytesLoaded: 0, bytesTotal: 0 };
  if (!hasResource(world, "assets")) return sum;
  const registry = world.resource("assets");
  const list = totals.get(registry);
  if (list === undefined) return sum;
  let pending = 0;
  try {
    pending = assetQueueOf(registry).pending;
  } catch {
    pending = 0;
  }
  if (pending === 0 && list.every((p) => p.loaded + p.failed >= p.total)) list.length = 0;
  for (const progress of list) {
    sum.loaded += progress.loaded;
    sum.failed += progress.failed;
    sum.total += progress.total;
    sum.bytesLoaded += progress.bytesLoaded;
    sum.bytesTotal += progress.bytesTotal;
  }
  return sum;
}

/**
 * The Asset IDs of a Chunk's bundle. The client Edit Layer store keeps no `place` ops' Prefabs and
 * the Level's own dependencies load with the Level, so the bundle is empty for now (a seam for the
 * Prefabs of `place` ops once the store exposes them; see the stream D notes).
 */
export function chunkBundleAssets(
  _world: World,
  _runtime: OpenWorldRuntime,
  _record: ChunkRecord,
): string[] {
  return [];
}

let warned = false;

/** Queues the record's bundle (step 2 of the streaming Frame). */
export function queueChunkBundle(
  world: World,
  runtime: OpenWorldRuntime,
  record: ChunkRecord,
): void {
  const bundle: AssetBundle = {
    id: `chunk:${record.id}`,
    assets: chunkBundleAssets(world, runtime, record) as AssetBundle["assets"],
  };
  const priority: AssetPriority = record.desired === "lowDetail" ? "near" : "visible";
  try {
    const handle = openWorldSourcesOf(world).loadBundle(world, bundle, priority);
    record.bundle = handle;
    if (
      handle === null || handle.progress.loaded + handle.progress.failed >= handle.progress.total
    ) {
      record.bundleDone = true;
      return;
    }
    handle.done.then(() => (record.bundleDone = true), () => (record.bundleDone = true));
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
