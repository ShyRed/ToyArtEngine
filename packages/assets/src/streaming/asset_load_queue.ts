/**
 * Asset bundles and the load queue (M13 §9, AST-11): Open World Chunks load their Assets as one
 * bundle each, `visible` before `near` before `prefetch` (FIFO within a priority), at most 4 loads
 * at a time; an Asset shared by several bundles loads once. Progress counts Assets and bytes (from
 * the Asset Manifest sizes); failures count in `failed` and log through the registry's errors.
 *
 * - A bundle's Assets are its listed IDs plus their transitive dependencies (dependencies first),
 *   aliases resolved, each once.
 * - The queue acquires one handle per Asset and keeps it while any bundle holds the Asset, so a
 *   finished bundle keeps its Assets loaded until `release(bundleId)`.
 * - Loading a bundle id that is still held returns its handle (and raises its priority when the
 *   new one is higher).
 *
 * @module
 */

import type { AssetId } from "../asset_id.ts";
import type { AssetHandle } from "../registry/asset_handle.ts";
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
  /** Resolves when every Asset of the bundle loaded or failed (or was cancelled). */
  readonly done: Promise<BundleProgress>;
  /** Calls listener on every progress change; returns the unsubscribe function. */
  onProgress(listener: (progress: BundleProgress) => void): () => void;
}

/** Options of an {@link AssetLoadQueue}. */
export interface AssetLoadQueueOptions {
  /** Loads at a time; default {@link DEFAULT_ASSET_LOAD_CONCURRENCY}. */
  readonly concurrency?: number;
}

/** Loads at a time (TUNED). */
export const DEFAULT_ASSET_LOAD_CONCURRENCY = 4;

/** What the queue uses of the registry. */
export type AssetLoadQueueRegistry = Pick<AssetRegistry, "acquire" | "entry" | "dependencies">;

const PRIORITY_RANK: Readonly<Record<AssetPriority, number>> = {
  visible: 0,
  near: 1,
  prefetch: 2,
};

type TaskState = "queued" | "loading" | "loaded" | "failed";

/** One Asset of the queue, shared by every bundle that lists it. */
interface AssetTask {
  readonly id: AssetId;
  readonly size: number;
  state: TaskState;
  handle: AssetHandle | null;
  /** Bundles holding the Asset. */
  readonly bundles: Set<BundleState>;
}

/** One bundle of the queue. */
class BundleState implements BundleHandle {
  readonly id: string;
  priority: AssetPriority;
  /** FIFO order within a priority (bumped when the priority changes). */
  order: number;
  readonly tasks: AssetTask[] = [];
  progress: BundleProgress = { loaded: 0, failed: 0, total: 0, bytesLoaded: 0, bytesTotal: 0 };
  readonly #listeners = new Set<(progress: BundleProgress) => void>();
  readonly done: Promise<BundleProgress>;
  #resolve!: (progress: BundleProgress) => void;
  settled = false;

  constructor(id: string, priority: AssetPriority, order: number) {
    this.id = id;
    this.priority = priority;
    this.order = order;
    this.done = new Promise((resolve) => (this.#resolve = resolve));
  }

  onProgress(listener: (progress: BundleProgress) => void): () => void {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  /** Recounts the progress from the tasks, notifies listeners and settles when complete. */
  update(): void {
    let loaded = 0, failed = 0, bytesLoaded = 0, bytesTotal = 0;
    for (const task of this.tasks) {
      bytesTotal += task.size;
      if (task.state === "loaded") {
        loaded++;
        bytesLoaded += task.size;
      } else if (task.state === "failed") failed++;
    }
    const next = { loaded, failed, total: this.tasks.length, bytesLoaded, bytesTotal };
    const p = this.progress;
    const changed = p.loaded !== loaded || p.failed !== failed || p.total !== next.total ||
      p.bytesTotal !== bytesTotal;
    this.progress = Object.freeze(next);
    if (changed) {
      for (const listener of [...this.#listeners]) listener(this.progress);
    }
    if (!this.settled && loaded + failed === next.total) {
      this.settled = true;
      this.#resolve(this.progress);
    }
  }
}

/** Loads bundles of Assets by priority. */
export class AssetLoadQueue {
  readonly #registry: AssetLoadQueueRegistry;
  readonly #concurrency: number;
  readonly #tasks = new Map<AssetId, AssetTask>();
  readonly #bundles = new Map<string, BundleState>();
  #order = 0;
  #loading = 0;

  /** Creates a queue over a registry. */
  constructor(registry: AssetLoadQueueRegistry, options: AssetLoadQueueOptions = {}) {
    const concurrency = options.concurrency ?? DEFAULT_ASSET_LOAD_CONCURRENCY;
    if (!Number.isInteger(concurrency) || concurrency < 1) {
      throw new RangeError(
        `AssetLoadQueue: concurrency must be an integer ≥ 1, got ${concurrency}`,
      );
    }
    this.#registry = registry;
    this.#concurrency = concurrency;
  }

  /** Loads a bundle's Assets and their dependencies; Assets shared with other bundles load once. */
  load(bundle: AssetBundle, priority: AssetPriority): BundleHandle {
    const existing = this.#bundles.get(bundle.id);
    if (existing !== undefined) {
      if (PRIORITY_RANK[priority] < PRIORITY_RANK[existing.priority]) {
        this.setPriority(bundle.id, priority);
      }
      return existing;
    }
    const state = new BundleState(bundle.id, priority, this.#order++);
    this.#bundles.set(bundle.id, state);
    for (const id of this.#expand(bundle.assets)) {
      let task = this.#tasks.get(id);
      if (task === undefined) {
        task = {
          id,
          size: this.#registry.entry(id)?.size ?? 0,
          state: "queued",
          handle: null,
          bundles: new Set(),
        };
        this.#tasks.set(id, task);
      }
      task.bundles.add(state);
      state.tasks.push(task);
    }
    state.update();
    this.#pump();
    return state;
  }

  /** Raises or lowers a queued bundle; started loads finish. Unknown ids are ignored. */
  setPriority(bundleId: string, priority: AssetPriority): void {
    const state = this.#bundles.get(bundleId);
    if (state === undefined || state.priority === priority) return;
    state.priority = priority;
    state.order = this.#order++;
    this.#pump();
  }

  /** Drops not-yet-started loads of a bundle (prefetch that became irrelevant); started loads finish. */
  cancel(bundleId: string): void {
    const state = this.#bundles.get(bundleId);
    if (state === undefined) return;
    this.#drop(state, (task) => task.state === "queued");
    state.update();
  }

  /** Drops a bundle: cancels its queued loads and releases its Assets no other bundle holds. */
  release(bundleId: string): void {
    const state = this.#bundles.get(bundleId);
    if (state === undefined) return;
    this.#drop(state, () => true);
    this.#bundles.delete(bundleId);
    state.update();
  }

  /** Assets queued or loading. */
  get pending(): number {
    let count = 0;
    for (const task of this.#tasks.values()) {
      if (task.state === "queued" || task.state === "loading") count++;
    }
    return count;
  }

  /** Progress over every bundle the queue holds. */
  progress(): BundleProgress {
    let loaded = 0, failed = 0, total = 0, bytesLoaded = 0, bytesTotal = 0;
    for (const task of this.#tasks.values()) {
      total++;
      bytesTotal += task.size;
      if (task.state === "loaded") {
        loaded++;
        bytesLoaded += task.size;
      } else if (task.state === "failed") failed++;
    }
    return { loaded, failed, total, bytesLoaded, bytesTotal };
  }

  /** The bundle's Assets plus transitive dependencies, dependencies first, each once. */
  #expand(ids: readonly AssetId[]): AssetId[] {
    const result: AssetId[] = [];
    const seen = new Set<AssetId>();
    const add = (id: AssetId) => {
      if (seen.has(id)) return;
      seen.add(id);
      result.push(id);
    };
    for (const id of ids) {
      const known = this.#registry.entry(id) !== undefined;
      if (known) {
        for (const dependency of this.#registry.dependencies(id, { transitive: true })) {
          add(dependency);
        }
      }
      add(id);
    }
    return result;
  }

  /** Removes `state` from the tasks `which` selects; tasks no bundle holds are released. */
  #drop(state: BundleState, which: (task: AssetTask) => boolean): void {
    for (let i = state.tasks.length - 1; i >= 0; i--) {
      const task = state.tasks[i];
      if (!which(task)) continue;
      state.tasks.splice(i, 1);
      task.bundles.delete(state);
      if (task.bundles.size > 0) continue;
      if (task.state === "loading") continue; // released when it settles
      this.#tasks.delete(task.id);
      task.handle?.release();
    }
  }

  /** Starts queued loads while below the concurrency. */
  #pump(): void {
    while (this.#loading < this.#concurrency) {
      const task = this.#next();
      if (task === null) return;
      this.#start(task);
    }
  }

  /** The queued task of the most urgent bundle (priority, then FIFO, then bundle order). */
  #next(): AssetTask | null {
    let best: AssetTask | null = null;
    let bestRank = Infinity;
    let bestOrder = Infinity;
    for (const task of this.#tasks.values()) {
      if (task.state !== "queued") continue;
      for (const bundle of task.bundles) {
        const rank = PRIORITY_RANK[bundle.priority];
        if (rank < bestRank || (rank === bestRank && bundle.order < bestOrder)) {
          best = task;
          bestRank = rank;
          bestOrder = bundle.order;
        } else if (rank === bestRank && bundle.order === bestOrder && best !== null) {
          // Same bundle: keep its list order.
          if (bundle.tasks.indexOf(task) < bundle.tasks.indexOf(best)) best = task;
        }
      }
    }
    return best;
  }

  #start(task: AssetTask): void {
    task.state = "loading";
    this.#loading++;
    const handle = this.#registry.acquire(task.id);
    task.handle = handle;
    const finish = (state: TaskState) => {
      this.#loading--;
      task.state = state;
      if (task.bundles.size === 0) {
        this.#tasks.delete(task.id);
        handle.release();
      }
      for (const bundle of task.bundles) bundle.update();
      this.#pump();
    };
    handle.ready.then(() => finish("loaded"), () => finish("failed"));
  }
}
