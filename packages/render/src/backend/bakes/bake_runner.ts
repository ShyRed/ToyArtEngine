/**
 * The Texture Bake runner (PROC-33; M21 contract §11.2): one slot per distinct bake (keyed by
 * `bakeSpecKey`, refcounted), filled one at a time from the Generation Cache or the GPU.
 *
 * - A slot starts on the neutral 1×1 bake; its listeners hear the baked texture once it is ready
 *   (a binding change of the material, never a new graph or pipeline: invariant I2).
 * - Pixels come from the cache (`bake` namespace, key `bakeCacheKey(spec, size, backend)`) or are
 *   rendered by the {@link BakePixelSource} and stored. Both paths upload the same RGBA8 pixels as a
 *   mipmapped `DataTexture`, so a warm load looks exactly like a cold one.
 * - Cache hits upload before the first playable Frame ({@link BakeRunner.whenCached}, awaited by
 *   the Level warm-up, which also compiles every recipe's pipeline while a miss waits). Misses are
 *   **deferred**: once the warm-up lets them go ({@link BakeRunner.startDeferred}) they render in
 *   play, at most one per drawn Frame ({@link BakeRunner.frame}), paced to `BAKE_FRAME_BUDGET_MS`
 *   of GPU submit per Frame. Since M23 (§9.3) the pacing is the {@link FrameBakeBudget} the
 *   Impostor bakes share: a bake starts only while the Frame's budget is open, and its submit
 *   time is spent from it. A Level change holds them again until its own warm-up is done. {@link BakeRunner.whenIdle} renders the rest at once (frozen-time captures
 *   and tests need the final bakes).
 * - Every slot wants `textureBakeSize`; when the slots in use exceed `textureBakeGpuBytes` the
 *   largest are halved (`fitBakeBudget`) and TAE2024 is logged once per Level.
 * - A bake that fails keeps the neutral texture and logs TAE2022; the Level still loads.
 * - A slot nobody uses is freed at once (texture disposed).
 *
 * @module
 */

import { bakeCacheKey, type GenerationCache, type TextureBakeSpec } from "@toyart/procgen";
import { getLogger } from "@toyart/core";
import { visualFidelityErrors } from "../../visual_fidelity_errors.ts";
import type { TextureBakeStats } from "../../bakes.ts";
import type { Texture, ThreeModule } from "../three_types.ts";
import { fitBakeBudget } from "./bake_budget.ts";
import { FrameBakeBudget } from "./frame_bake_budget.ts";
import { bakeUniformValues } from "./bake_params.ts";
import { bakeSpecKey } from "./bake_spec_key.ts";
import { bakeDataTexture, bakeGpuBytes, neutralBakeTexture } from "./bake_textures.ts";
import type { BakePixelSource } from "./gpu_bake_source.ts";

/** Called with a slot's texture whenever it changes. */
export type BakeListener = (texture: Texture) => void;

/** One use of a bake; `release` once when the user stops sampling it. */
export interface BakeLease {
  /** The texture to sample now (neutral until the bake is ready). */
  readonly texture: Texture;
  release(): void;
}

/** What the runner needs from its host. */
export interface BakeRunnerOptions {
  readonly three: ThreeModule;
  /** Null: no GPU baking here (recording stand-ins); misses keep the neutral bake silently. */
  readonly source: BakePixelSource | null;
  /** The Generation Cache (opened lazily by the host). */
  readonly cache: Promise<GenerationCache>;
  readonly backend: "webgpu" | "webgl2";
  /** The Quality's `textureBakeSize` and `textureBakeGpuBytes`. */
  readonly quality: () => { readonly sizePx: number; readonly budgetBytes: number };
  /** The current Level's name (TAE2024, and `totalMs` restarts when it changes). */
  readonly levelName: () => string;
  /** Wall clock in ms for `stats.totalMs`. */
  readonly now: () => number;
  /**
   * The backend's shared per-Frame bake budget (M23 §9.3), whose owner calls `beginFrame()` once
   * per worked Frame. Absent: the runner keeps a budget of its own and begins its Frame in
   * {@link BakeRunner.frame}.
   */
  readonly budget?: FrameBakeBudget;
}

interface BakeSlot {
  readonly key: string;
  readonly spec: TextureBakeSpec;
  references: number;
  /** The size the budget gives this slot; the texture is (or will be) this size. */
  sizePx: number;
  /** The size of the resident texture (0 = neutral). */
  residentPx: number;
  texture: Texture;
  failed: boolean;
  queued: boolean;
  /** True while the slot waits in the deferred list (a cache miss to render in play). */
  deferred: boolean;
  readonly listeners: Set<BakeListener>;
}

/** The runner behind `renderer.bakes` (see the module doc). */
export class BakeRunner {
  readonly #options: BakeRunnerOptions;
  readonly #slots = new Map<string, BakeSlot>();
  /** Slots waiting for their cache lookup (or upload). */
  readonly #queue: BakeSlot[] = [];
  /** Cache misses waiting to render on the GPU in play. */
  readonly #deferred: BakeSlot[] = [];
  readonly #stats = {
    resident: 0,
    gpuBytes: 0,
    rendered: 0,
    cacheHits: 0,
    cacheMisses: 0,
    totalMs: 0,
  };
  #pump: Promise<void> | null = null;
  /** The deferred bake rendering now, or null. */
  #inFlight: Promise<void> | null = null;
  /** False while a Level loads: deferred bakes wait for its warm-up ({@link startDeferred}). */
  #open = true;
  /** The per-Frame bake budget (shared with the Impostor bakes, M23 §9.3). */
  readonly #budget: FrameBakeBudget;
  /** True when the runner owns {@link #budget} and so begins its Frames. */
  readonly #ownsBudget: boolean;
  /** {@link whenIdle} calls in progress. */
  #draining = 0;
  /** Slots in their cache lookup (or upload) now (0 or 1). */
  #lookingUp = 0;
  /** Lookups and GPU bakes finished (M24 §3.4). */
  #completed = 0;
  #level = "";
  #budgetWarned = false;
  #disposed = false;

  constructor(options: BakeRunnerOptions) {
    this.#options = options;
    this.#ownsBudget = options.budget === undefined;
    this.#budget = options.budget ?? new FrameBakeBudget();
  }

  /** Live counters (`renderer.bakes.stats`). */
  get stats(): TextureBakeStats {
    return this.#stats;
  }

  /** Starts using the bake of `spec`; `listener` hears every later texture of it. */
  acquire(spec: TextureBakeSpec, listener: BakeListener): BakeLease {
    const key = bakeSpecKey(spec);
    let slot = this.#slots.get(key);
    if (slot === undefined) {
      slot = {
        key,
        spec,
        references: 0,
        sizePx: this.#options.quality().sizePx,
        residentPx: 0,
        texture: neutralBakeTexture(this.#options.three),
        failed: false,
        queued: false,
        deferred: false,
        listeners: new Set(),
      };
      this.#slots.set(key, slot);
      this.#fit();
      this.#enqueue(slot);
    }
    slot.references++;
    slot.listeners.add(listener);
    const owned = slot;
    let released = false;
    return {
      texture: owned.texture,
      release: () => {
        if (released) return;
        released = true;
        owned.listeners.delete(listener);
        if (--owned.references === 0) this.#free(owned);
      },
    };
  }

  /**
   * Resolves when every requested bake is resident, failed or deferred: cache hits are uploaded,
   * and while a miss waits every recipe's pipeline is compiled (`BakePixelSource.warm`), so the
   * deferred bakes build none in play. Holds the deferred bakes until {@link startDeferred}: the
   * Level warm-up calls this first and lets them go when it is done.
   */
  async whenCached(): Promise<void> {
    this.#open = false;
    while (this.#pump !== null) await this.#pump;
    if (this.#deferred.length > 0) this.#options.source?.warm();
  }

  /**
   * The Level warm-up is done: deferred bakes render from the next drawn Frame on. Records the
   * warmed-up Level, so a miss first looked up later in the same Level (an Open World's Chunks
   * bring their bakes after the start-up warm-up) does not hold the deferred bakes again.
   */
  startDeferred(): void {
    this.#startLevel();
    this.#open = true;
  }

  /**
   * Once per drawn Frame: starts the next deferred bake when the warm-up let them go, none is
   * rendering and the Frame's bake budget is open (no rest Frame, budget left). At most one bake
   * per Frame; allocation-free when nothing waits.
   */
  frame(): void {
    if (this.#ownsBudget) this.#budget.beginFrame();
    if (!this.#open || this.#inFlight !== null || this.#deferred.length === 0) return;
    if (!this.#budget.open) return;
    this.#startDeferred(true);
  }

  /** Resolves when every requested bake is resident (or failed); renders deferred ones at once. */
  async whenIdle(): Promise<void> {
    this.#draining++;
    try {
      for (;;) {
        if (this.#pump !== null) await this.#pump;
        else if (this.#inFlight !== null) await this.#inFlight;
        else if (this.#deferred.length > 0) this.#startDeferred(false);
        else return;
      }
    } finally {
      this.#draining--;
    }
  }

  /**
   * True while a {@link whenIdle} call renders the remaining bakes. The backend keeps the last
   * Frame meanwhile: a bake's pixel readback waits for its GPU fence, and on a software rasterizer
   * every scene Frame queued in front of it made one bake take seconds (M21 §11.2).
   */
  get draining(): boolean {
    return this.#draining > 0;
  }

  /**
   * Bakes not resident yet (M24 §3.4 `texture-bakes`): slots waiting for or in their cache lookup,
   * deferred misses and the bake rendering now. Allocation-free.
   */
  get pending(): number {
    return this.#queue.length + this.#lookingUp + this.#deferred.length +
      (this.#inFlight === null ? 0 : 1);
  }

  /** Cache lookups and GPU bakes finished since creation (M24 §3.4); never decreases. */
  get completed(): number {
    return this.#completed;
  }

  /** A Quality switch: every slot moves to the new size (re-baked, from cache when it can). */
  applyQuality(): void {
    if (this.#fit()) this.#budgetWarned = false;
    for (const slot of this.#slots.values()) this.#enqueue(slot);
  }

  dispose(): void {
    this.#disposed = true;
    for (const slot of [...this.#slots.values()]) this.#free(slot);
    this.#queue.length = 0;
    this.#deferred.length = 0;
    this.#options.source?.dispose();
  }

  /** Halves the largest slots over the budget; true when a size changed. */
  #fit(): boolean {
    const { sizePx, budgetBytes } = this.#options.quality();
    const slots = [...this.#slots.values()];
    const fit = fitBakeBudget(slots.map(() => sizePx), budgetBytes);
    let changed = false;
    slots.forEach((slot, i) => {
      if (slot.sizePx === fit.sizes[i]) return;
      slot.sizePx = fit.sizes[i];
      changed = true;
      this.#enqueue(slot);
    });
    if (fit.halved && !this.#budgetWarned) {
      this.#budgetWarned = true;
      getLogger("render").warn(visualFidelityErrors.bakeBudgetExceeded({
        level: this.#options.levelName(),
        gpuBytes: fit.requestedBytes,
        budget: budgetBytes,
      }));
    }
    return changed;
  }

  #enqueue(slot: BakeSlot): void {
    if (slot.queued || this.#disposed) return;
    if (slot.residentPx === slot.sizePx || (slot.failed && slot.residentPx === 0)) return;
    slot.queued = true;
    this.#queue.push(slot);
    this.#pump ??= this.#run().finally(() => this.#pump = null);
  }

  async #run(): Promise<void> {
    this.#startLevel();
    while (this.#queue.length > 0) {
      const slot = this.#queue.shift()!;
      slot.queued = false;
      if (this.#stale(slot)) continue;
      const started = this.#options.now();
      this.#lookingUp++;
      try {
        await this.#lookUp(slot);
      } finally {
        this.#lookingUp--;
        this.#completed++;
      }
      this.#stats.totalMs += this.#options.now() - started;
    }
  }

  /** True when the slot was freed or already shows the size it wants. */
  #stale(slot: BakeSlot): boolean {
    return this.#slots.get(slot.key) !== slot || slot.residentPx === slot.sizePx;
  }

  /** `totalMs` counts from the start of the Level's load; a new Level holds deferred bakes. */
  #startLevel(): void {
    const level = this.#options.levelName();
    if (level === this.#level) return;
    this.#level = level;
    this.#stats.totalMs = 0;
    this.#budgetWarned = false;
    this.#open = false;
  }

  /** Uploads the cached pixels of the slot's size, or defers a miss to the GPU. */
  async #lookUp(slot: BakeSlot): Promise<void> {
    const sizePx = slot.sizePx;
    let pixels: Uint8Array | null;
    try {
      const cache = await this.#options.cache;
      pixels = await cache.get("bake", bakeCacheKey(slot.spec, sizePx, this.#options.backend));
    } catch {
      pixels = null; // A cache that cannot answer is a miss (I4): the GPU bakes the slot.
    }
    if (pixels !== null && pixels.byteLength === sizePx * sizePx * 4) {
      this.#stats.cacheHits++;
      this.#place(slot, pixels, sizePx);
      return;
    }
    this.#stats.cacheMisses++;
    if (this.#options.source === null || slot.deferred) return;
    slot.deferred = true;
    this.#deferred.push(slot);
  }

  /** Renders the next deferred slot; `paced` spends its submit time from the Frame's budget. */
  #startDeferred(paced: boolean): void {
    const slot = this.#deferred.shift()!;
    slot.deferred = false;
    if (this.#stale(slot) || slot.failed) return;
    this.#inFlight = this.#render(slot, paced).finally(() => {
      this.#inFlight = null;
      this.#completed++;
    });
  }

  /** Renders the slot on the GPU at its size, stores the pixels and shows them. */
  async #render(slot: BakeSlot, paced: boolean): Promise<void> {
    const source = this.#options.source!;
    const sizePx = slot.sizePx;
    const started = this.#options.now();
    try {
      source.warm();
      const rendering = source.render(slot.spec, bakeUniformValues(slot.spec), sizePx);
      if (paced) this.#budget.spend(this.#options.now() - started);
      const pixels = await rendering;
      this.#stats.rendered++;
      this.#place(slot, pixels, sizePx);
      const key = bakeCacheKey(slot.spec, sizePx, this.#options.backend);
      // Best effort (I4): the pixels are shown whether or not the cache stores them. Not awaited:
      // the cache stores one put at a time, so a bake waiting for its own put also waited for
      // every Impostor atlas, figure and job queued before it, and a drain of a cold Level at
      // `high` outlasted the settle limit (M24 §3.4 note (CI)). `generation-cache-writes` counts
      // the put until it is stored.
      void this.#options.cache.then((cache) => cache.put("bake", key, pixels)).catch(() => {});
    } catch (error) {
      this.#fail(slot, error);
    } finally {
      this.#stats.totalMs += this.#options.now() - started;
    }
  }

  /** Shows `pixels` when the slot still wants that size. */
  #place(slot: BakeSlot, pixels: Uint8Array, sizePx: number): void {
    if (this.#slots.get(slot.key) !== slot || slot.sizePx !== sizePx) return;
    this.#show(slot, bakeDataTexture(this.#options.three, pixels, sizePx, `bake:${slot.key}`));
    slot.residentPx = sizePx;
  }

  /** A bake that failed keeps the neutral texture (TAE2022). */
  #fail(slot: BakeSlot, error: unknown): void {
    slot.failed = true;
    getLogger("render").warn(visualFidelityErrors.bakeFailed({
      kind: "texture",
      key: slot.key,
      reason: error instanceof Error ? error.message : String(error),
    }));
  }

  #show(slot: BakeSlot, texture: Texture): void {
    this.#release(slot);
    slot.texture = texture;
    this.#stats.resident++;
    this.#stats.gpuBytes += bakeGpuBytes(slot.sizePx);
    for (const listener of slot.listeners) listener(texture);
  }

  /** Disposes the slot's baked texture, if any (the neutral one is shared). */
  #release(slot: BakeSlot): void {
    if (slot.residentPx === 0) return;
    slot.texture.dispose();
    this.#stats.resident--;
    this.#stats.gpuBytes -= bakeGpuBytes(slot.residentPx);
    slot.residentPx = 0;
  }

  #free(slot: BakeSlot): void {
    this.#release(slot);
    slot.listeners.clear();
    this.#slots.delete(slot.key);
    if (!this.#disposed) this.#fit();
  }
}
