/**
 * The Texture Bake runner (PROC-33; M21 contract §11.2): one slot per distinct bake (keyed by
 * `bakeSpecKey`, refcounted), filled one at a time from the Generation Cache or the GPU.
 *
 * - A slot starts on the neutral 1×1 bake; its listeners hear the baked texture once it is ready.
 * - Pixels come from the cache (`bake` namespace, key `bakeCacheKey(spec, size, backend)`) or are
 *   rendered by the {@link BakePixelSource} and stored. Both paths upload the same RGBA8 pixels as a
 *   mipmapped `DataTexture`, so a warm load looks exactly like a cold one.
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
  readonly listeners: Set<BakeListener>;
}

/** The runner behind `renderer.bakes` (see the module doc). */
export class BakeRunner {
  readonly #options: BakeRunnerOptions;
  readonly #slots = new Map<string, BakeSlot>();
  readonly #queue: BakeSlot[] = [];
  readonly #stats = {
    resident: 0,
    gpuBytes: 0,
    rendered: 0,
    cacheHits: 0,
    cacheMisses: 0,
    totalMs: 0,
  };
  #pump: Promise<void> | null = null;
  #level = "";
  #budgetWarned = false;
  #disposed = false;

  constructor(options: BakeRunnerOptions) {
    this.#options = options;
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

  /** Resolves when every queued bake is resident (or failed). */
  async whenIdle(): Promise<void> {
    while (this.#pump !== null) await this.#pump;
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
      if (this.#slots.get(slot.key) !== slot || slot.residentPx === slot.sizePx) continue;
      const started = this.#options.now();
      await this.#bake(slot);
      this.#stats.totalMs += this.#options.now() - started;
    }
  }

  /** `totalMs` counts from the start of the Level's load. */
  #startLevel(): void {
    const level = this.#options.levelName();
    if (level === this.#level) return;
    this.#level = level;
    this.#stats.totalMs = 0;
    this.#budgetWarned = false;
  }

  async #bake(slot: BakeSlot): Promise<void> {
    const sizePx = slot.sizePx;
    const cacheKey = bakeCacheKey(slot.spec, sizePx, this.#options.backend);
    let pixels: Uint8Array | null = null;
    try {
      const cache = await this.#options.cache;
      const cached = await cache.get("bake", cacheKey);
      if (cached !== null && cached.byteLength === sizePx * sizePx * 4) {
        pixels = cached;
        this.#stats.cacheHits++;
      } else {
        this.#stats.cacheMisses++;
        const source = this.#options.source;
        if (source === null) return;
        source.warm();
        pixels = await source.render(slot.spec, bakeUniformValues(slot.spec), sizePx);
        this.#stats.rendered++;
        await cache.put("bake", cacheKey, pixels);
      }
    } catch (error) {
      slot.failed = true;
      getLogger("render").warn(visualFidelityErrors.bakeFailed({
        kind: "texture",
        key: slot.key,
        reason: error instanceof Error ? error.message : String(error),
      }));
      return;
    }
    if (this.#slots.get(slot.key) !== slot || slot.sizePx !== sizePx) return;
    this.#show(slot, bakeDataTexture(this.#options.three, pixels, sizePx, `bake:${slot.key}`));
    slot.residentPx = sizePx;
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
