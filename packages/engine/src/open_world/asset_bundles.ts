/**
 * `game.assets.loadBundle` (M13 §9, AST-11): one `AssetLoadQueue` per Game, added to the Game's
 * registry object. Every Game has it; the Open World's per-Chunk bundles (`chunk_bundles.ts`) use
 * the same queue. `OpenWorldStats.assets` is the queue's progress over the bundles it holds, so the
 * bookkeeping stays bounded by the Chunks around the Player.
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
import type { World } from "@toyart/core";

/** `game.assets.loadBundle` (§9): what the Game's asset queue adds to the registry. */
export interface GameAssetBundles {
  /** Loads a bundle's Assets and their dependencies with one queue per Game. */
  loadBundle(bundle: AssetBundle, priority: AssetPriority): BundleHandle;
}

const queues = new WeakMap<AssetRegistry, AssetLoadQueue>();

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
      value: (bundle: AssetBundle, priority: AssetPriority): BundleHandle =>
        assetQueueOf(registry).load(bundle, priority),
    });
  }
  return target as AssetRegistry & GameAssetBundles;
}

/** True when `world` has a Resource named `name`. */
function hasAssets(world: World): boolean {
  return world.registry.resources().some((resource) => resource.name === "assets");
}

/** Progress over every bundle the Game's queue holds (zeros before the first bundle). */
export function bundleTotals(world: World): BundleProgress {
  const queue = hasAssets(world) ? queues.get(world.resource("assets")) : undefined;
  return queue?.progress() ?? { loaded: 0, failed: 0, total: 0, bytesLoaded: 0, bytesTotal: 0 };
}

/** Releases a bundle of the Game's queue (nothing when the queue or the bundle does not exist). */
export function releaseGameBundle(world: World, bundleId: string): void {
  if (!hasAssets(world)) return;
  queues.get(world.resource("assets"))?.release(bundleId);
}
