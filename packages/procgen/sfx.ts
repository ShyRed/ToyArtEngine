/**
 * @toyart/procgen/sfx: the SFX synth (PROC-13, AUD-08; M14 contract §9.1–§9.3, ADR 0093), loaded
 * on demand.
 *
 * SFX Presets are data (the types are exported from `@toyart/procgen`); this entry validates them
 * (`validateSfxPreset`, TAE7950), renders them with one deterministic DSP (`renderSfx`,
 * `sfxLength`), names the Seeds of their variants (`sfxVariantSeed`), fingerprints renders
 * (`hashSamples`) and ships the 16 toy presets (`SHIPPED_SFX_PRESETS`). The DSP building blocks are
 * exported for the `toy-synth` worklet and Game tools.
 *
 * DOM-free and worker-safe: it runs on the main thread and inside the AudioWorkletGlobalScope, and
 * imports only core's pure seed, PRNG and error helpers. Eager modules never import it statically
 * (`@toyart/audio/runtime` loads it with `import()`).
 *
 * @module
 */

// Rendering (§9.2).
export type { RenderSfxOptions } from "./src/sfx/render_sfx.ts";
export { renderSfx } from "./src/sfx/render_sfx.ts";
export { layerDurationMs, presetDurationMs, sfxLength } from "./src/sfx/sfx_timing.ts";
export { sfxVariantSeed } from "./src/sfx/sfx_seeds.ts";
export { hashSamples } from "./src/sfx/sfx_hash.ts";

// Validation (§9.1) and the error (TAE7950).
export { validateRenderOptions, validateSfxPreset } from "./src/sfx/sfx_preset.ts";
export { SFX_WAVES } from "./src/sfx/sfx_layer_check.ts";
export { sfxErrors } from "./src/sfx/sfx_errors.ts";

// Shipped presets (§9.3).
export { SHIPPED_SFX_PRESETS } from "./src/sfx/shipped_sfx_presets.ts";

// Constants.
export {
  SFX_MAX_ARPEGGIO_NOTES,
  SFX_MAX_DURATION_MS,
  SFX_MAX_GRAINS,
  SFX_MAX_HZ,
  SFX_MAX_LAYERS,
  SFX_MAX_Q,
  SFX_MAX_SAMPLE_RATE,
  SFX_MIN_HZ,
  SFX_MIN_Q,
  SFX_MIN_SAMPLE_RATE,
  SFX_PEAK,
  SFX_TAIL_MS,
} from "./src/sfx/sfx_constants.ts";

// DSP building blocks (the worklet and Game tools).
export type { EnvelopeTimes } from "./src/sfx/envelope.ts";
export { envelopeAt, envelopeDuration } from "./src/sfx/envelope.ts";
export type { OscillatorShape } from "./src/sfx/oscillators.ts";
export { Oscillator, polyBlep, SinePhase } from "./src/sfx/oscillators.ts";
export { PinkNoise, whiteNoise } from "./src/sfx/noise.ts";
export type { SvfType } from "./src/sfx/filters.ts";
export { StateVariableFilter, sweepHz } from "./src/sfx/filters.ts";
export { ModalVoice } from "./src/sfx/modal.ts";
export { FmVoice } from "./src/sfx/fm.ts";
export { KazooVoice } from "./src/sfx/kazoo.ts";
export type { PluckTuning } from "./src/sfx/pluck.ts";
export { PLUCK_LOOP_GAIN, pluckTuning, PluckVoice } from "./src/sfx/pluck.ts";
export type { ResolvedPitch } from "./src/sfx/pitch_curve.ts";
export { PitchCurve, slideRatio } from "./src/sfx/pitch_curve.ts";

// The preset types, for callers that import only this entry.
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
