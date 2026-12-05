/**
 * The SFX Variant cache (M14 contract §9.4): {@link SFX_VARIANTS} seeded renders per preset,
 * `SfxVariation` and sample rate, rendered on first use (or by `preload`) and kept. A play picks
 * variant `seed % 4`; the core applies pitch and volume jitter on top.
 *
 * @module
 */

import type { SfxPreset, SfxVariation } from "@toyart/procgen";
import { sfxVariantSeed, validateRenderOptions } from "@toyart/procgen/sfx";
import type { SfxRenderer } from "./offline_render.ts";
import type { SfxPresetRegistry } from "./sfx_presets.ts";
import { audioRuntimeErrors } from "../audio_runtime_errors.ts";

/** Cached renders per preset and variation (TUNED). */
export const SFX_VARIANTS = 4;

/** The cache key part of a variation (defaults: pitchScale 1, decayScale 1, gainDb 0). */
export function variationKey(variation: SfxVariation | undefined): string {
  if (variation === undefined) return DEFAULT_VARIATION_KEY;
  const pitch = variation.pitchScale ?? 1;
  const decay = variation.decayScale ?? 1;
  const gain = variation.gainDb ?? 0;
  if (pitch === 1 && decay === 1 && gain === 0) return DEFAULT_VARIATION_KEY;
  return `${pitch}|${decay}|${gain}`;
}

const DEFAULT_VARIATION_KEY = "1|1|0";

/** The variants of one preset and variation. */
interface CacheEntry {
  readonly buffers: (AudioBuffer | null)[];
  readonly pending: (Promise<AudioBuffer> | null)[];
}

/** Renders and keeps SFX Variants for one sample rate. */
export class SfxCache {
  readonly #presets: SfxPresetRegistry;
  readonly #renderer: SfxRenderer;
  readonly #sampleRate: number;
  /** name → variation key → entry. */
  readonly #entries = new Map<string, Map<string, CacheEntry>>();
  #count = 0;

  /** Renders through `renderer` at `sampleRate`; drops a preset's variants when it is redefined. */
  constructor(presets: SfxPresetRegistry, renderer: SfxRenderer, sampleRate: number) {
    this.#presets = presets;
    this.#renderer = renderer;
    this.#sampleRate = sampleRate;
    presets.onDefine((name) => this.invalidate(name));
  }

  /** Rendered variants in the cache. */
  get count(): number {
    return this.#count;
  }

  /**
   * The buffer of variant `variant % 4` of `name`: the buffer itself when rendered, else a promise.
   * The first request of a preset and variation starts all four renders. Unknown name: TAE9803.
   */
  buffer(
    name: string,
    variant: number,
    variation: SfxVariation | undefined,
  ): AudioBuffer | Promise<AudioBuffer> {
    const preset = this.#presets.get(name);
    if (preset === null) {
      return Promise.reject(audioRuntimeErrors.unknownSfx({ ref: `sfx.${name}`, candidates: [] }));
    }
    try {
      this.#validate(name, variation);
    } catch (error) {
      return Promise.reject(error);
    }
    const entry = this.#entry(name, preset, variation);
    const index = ((Math.floor(variant) % SFX_VARIANTS) + SFX_VARIANTS) % SFX_VARIANTS;
    return entry.buffers[index] ?? entry.pending[index]!;
  }

  /** Renders every variant of `name` ahead of the first play. */
  async preload(name: string, variation?: SfxVariation): Promise<void> {
    const preset = this.#presets.get(name);
    if (preset === null) {
      throw audioRuntimeErrors.unknownSfx({ ref: `sfx.${name}`, candidates: [] });
    }
    this.#validate(name, variation);
    const entry = this.#entry(name, preset, variation);
    for (let i = 0; i < SFX_VARIANTS; i++) {
      if (entry.buffers[i] === null) await entry.pending[i];
    }
  }

  /** Drops every cached variant of `name` (renders in flight are not stored). */
  invalidate(name: string): void {
    const byVariation = this.#entries.get(name);
    if (byVariation === undefined) return;
    byVariation.forEach((entry) => {
      for (const buffer of entry.buffers) if (buffer !== null) this.#count--;
    });
    this.#entries.delete(name);
  }

  /** TAE7950 for an invalid variation or sample rate, before any entry or render exists. */
  #validate(name: string, variation: SfxVariation | undefined): void {
    validateRenderOptions(name, { seed: 0, sampleRate: this.#sampleRate, variation });
  }

  #entry(name: string, preset: SfxPreset, variation: SfxVariation | undefined): CacheEntry {
    const key = variationKey(variation);
    let byVariation = this.#entries.get(name);
    if (byVariation === undefined) {
      byVariation = new Map();
      this.#entries.set(name, byVariation);
    }
    const existing = byVariation.get(key);
    if (existing !== undefined) return existing;
    const entry: CacheEntry = {
      buffers: new Array<AudioBuffer | null>(SFX_VARIANTS).fill(null),
      pending: new Array<Promise<AudioBuffer> | null>(SFX_VARIANTS).fill(null),
    };
    byVariation.set(key, entry);
    for (let i = 0; i < SFX_VARIANTS; i++) {
      const seed = sfxVariantSeed(name, i);
      const isCurrent = () => this.#entries.get(name)?.get(key) === entry;
      const pending = this.#renderer.render(preset, seed, variation, this.#sampleRate).then(
        (buffer) => {
          if (isCurrent()) {
            entry.buffers[i] = buffer;
            entry.pending[i] = null;
            this.#count++;
          }
          return buffer;
        },
        (error: unknown) => {
          // A failed render is not cached, so a later play tries again.
          if (isCurrent()) this.invalidate(name);
          throw error;
        },
      );
      // Variants nobody awaits must not surface as unhandled rejections.
      pending.catch(() => {});
      entry.pending[i] = pending;
    }
    return entry;
  }
}
