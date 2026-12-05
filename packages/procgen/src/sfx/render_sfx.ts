/**
 * `renderSfx` (M14 contract §9.2, ADR 0093): the one deterministic DSP every SFX variant is
 * rendered by, on the main thread and in the `toy-synth` AudioWorklet. Pure: the same
 * `(preset, seed, sampleRate, variation)` gives byte-identical samples in one build. No DOM, no
 * `Math.random`, no globals; only core's pure seed and PRNG helpers.
 *
 * @module
 */

// By file, not the `@toyart/core` barrel: the AudioWorklet bundle must not carry core ECS.
import { deriveSeed } from "../../../core/src/random/derive_seed.ts";
import { SeededRandom } from "../../../core/src/random/seeded_random.ts";
import { renderLayer } from "./render_layer.ts";
import { SFX_PEAK } from "./sfx_constants.ts";
import { validateRenderOptions, validateSfxPreset } from "./sfx_preset.ts";
import { sfxLength } from "./sfx_timing.ts";
import type { SfxPreset, SfxVariation } from "./sfx_types.ts";

/** How {@link renderSfx} renders one variant. */
export interface RenderSfxOptions {
  /** uint32; picks the variant (ranges, arpeggio order, grains, noise). */
  readonly seed: number;
  /** 8000..192000 Hz. */
  readonly sampleRate: number;
  readonly variation?: SfxVariation;
}

/**
 * Renders a preset to mono samples, peak-normalized to SFX_PEAK (0.5, −6 dBFS), then scaled by
 * `variation.gainDb`. `sfxLength(preset, sampleRate, variation)` samples long. Validates the preset
 * and the options first (TAE7950).
 *
 * Layer `i` draws its ranges from `deriveSeed(seed, "layer", i)` and its noise from
 * `deriveSeed(seed, "noise", i)`, so adding a layer never changes the others. All math is float64;
 * the result is written to Float32 at the end.
 */
export function renderSfx(preset: SfxPreset, options: RenderSfxOptions): Float32Array {
  validateSfxPreset(preset);
  validateRenderOptions(preset.name, options);
  const { sampleRate, variation } = options;
  const seed = options.seed >>> 0;
  const mix = new Float64Array(sfxLength(preset, sampleRate, variation));
  const pitchScale = variation?.pitchScale ?? 1;
  const decayScale = variation?.decayScale ?? 1;

  preset.layers.forEach((layer, i) => {
    renderLayer(layer, mix, {
      sampleRate,
      pitchScale,
      decayScale,
      random: new SeededRandom(deriveSeed(seed, "layer", i)),
      noise: new SeededRandom(deriveSeed(seed, "noise", i)),
    });
  });

  let peak = 0;
  for (let i = 0; i < mix.length; i++) {
    const magnitude = Math.abs(mix[i]);
    if (magnitude > peak) peak = magnitude;
  }
  const out = new Float32Array(mix.length);
  if (peak === 0) return out;
  const scale = SFX_PEAK * Math.pow(10, (variation?.gainDb ?? 0) / 20) / peak;
  for (let i = 0; i < mix.length; i++) out[i] = mix[i] * scale;
  return out;
}
