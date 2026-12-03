/**
 * Asset bundles and the load queue (M13 §9, AST-11): Open World Chunks load their Assets as one
 * bundle each, `visible` before `near` before `prefetch` (FIFO within a priority), at most 4 loads
 * at a time; an Asset shared by several bundles loads once. Progress counts Assets and bytes (from
 * the Asset Manifest sizes); failures count in `failed` and log through the registry's errors.
 *
 * M13 seed: the public types; stream C implements the bodies.
 *
 * @module
 */

import type { AssetId } from "../asset_id.ts";
import type { AssetRegistry } from "../registry/asset_registry.ts";

/** How urgently a bundle is needed: on screen, near the Player, or ahead of the Player. */
export type AssetPriority = "visible" | "near" | "prefetch";

/** A named set of Assets loaded together (one per Open World Chunk: "chunk:x,z"). */
export interface AssetBundle {
  readonly id: string;
  readonly assets: readonly AssetId[];
}

/** Load progress of one bundle (or of every bundle queued since the queue was last idle). */
export interface BundleProgress {
  readonly loaded: number;
  readonly failed: number;
  readonly total: number;
  readonly bytesLoaded: number;
  /** From the Asset Manifest sizes. */
  readonly bytesTotal: number;
}

/** A queued bundle. */
export interface BundleHandle {
  readonly id: string;
  readonly progress: Readonly<BundleProgress>;
  /** Resolves when every Asset of the bundle loaded or failed. */
  readonly done: Promise<BundleProgress>;
  /** Calls listener on every progress change; returns the unsubscribe function. */
  onProgress(listener: (progress: BundleProgress) => void): () => void;
}

/** Options of an {@link AssetLoadQueue}. */
export interface AssetLoadQueueOptions {
  /** Loads at a time; default 4. */
  readonly concurrency?: number;
}

/** Loads bundles of Assets by priority. */
export class AssetLoadQueue {
  /** Creates a queue over a registry. */
  constructor(registry: AssetRegistry, options: AssetLoadQueueOptions = {}) {
    void registry;
    void options;
  }

  /** Loads a bundle's Assets and their dependencies; Assets shared with other bundles load once. */
  load(bundle: AssetBundle, priority: AssetPriority): BundleHandle {
    void bundle;
    void priority;
    throw new Error("M13: not implemented");
  }

  /** Raises or lowers a queued bundle; started loads finish. */
  setPriority(bundleId: string, priority: AssetPriority): void {
    void bundleId;
    void priority;
    throw new Error("M13: not implemented");
  }

  /** Drops not-yet-started loads of a bundle (prefetch that became irrelevant). */
  cancel(bundleId: string): void {
    void bundleId;
    throw new Error("M13: not implemented");
  }

  /** Assets queued or loading. */
  get pending(): number {
    throw new Error("M13: not implemented");
  }
}
