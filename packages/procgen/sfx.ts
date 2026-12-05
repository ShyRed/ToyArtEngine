/**
 * @toyart/procgen/sfx: SFX Preset validation and the SFX synth DSP (M14 contract §9.2).
 *
 * TEMPORARY: written by stream B2 so `@toyart/audio`'s sound sources compile and test alone. The
 * integrator replaces this file and `src/sfx/render_sfx.ts` with stream A's real module.
 *
 * @module
 */

export type {
  SfxEnvelope,
  SfxFilter,
  SfxLayer,
  SfxPitch,
  SfxPreset,
  SfxValue,
  SfxVariation,
  SfxWave,
} from "./src/sfx/sfx_types.ts";
export type { RenderSfxOptions } from "./src/sfx/render_sfx.ts";
export {
  hashSamples,
  renderSfx,
  SFX_MAX_DURATION_MS,
  SFX_PEAK,
  sfxLength,
  sfxVariantSeed,
  SHIPPED_SFX_PRESETS,
  validateSfxPreset,
} from "./src/sfx/render_sfx.ts";
