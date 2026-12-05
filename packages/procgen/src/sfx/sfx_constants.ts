/**
 * The numbers of the SFX synth (PROC-13, M14 contract §9.1–§9.2): output level, limits checked by
 * `validateSfxPreset` and the fixed parts of the DSP.
 *
 * @module
 */

/** Peak of every rendered SFX variant before `SfxVariation.gainDb`: 0.5 (−6 dBFS). */
export const SFX_PEAK = 0.5;

/** Longest SFX Preset (every layer with its delay, arpeggio and grains), ms. */
export const SFX_MAX_DURATION_MS = 2000;

/** Silence appended after the longest layer, ms. */
export const SFX_TAIL_MS = 10;

/** Most layers in one preset. */
export const SFX_MAX_LAYERS = 4;

/** Lowest frequency a preset may name, Hz. */
export const SFX_MIN_HZ = 20;
/** Highest frequency a preset may name, Hz. */
export const SFX_MAX_HZ = 20000;

/** Lowest filter Q. */
export const SFX_MIN_Q = 0.1;
/** Highest filter Q. */
export const SFX_MAX_Q = 30;

/** Most notes in one arpeggio. */
export const SFX_MAX_ARPEGGIO_NOTES = 8;

/** Most grains of one layer. */
export const SFX_MAX_GRAINS = 8;

/** Most filters of one layer. */
export const SFX_MAX_FILTERS = 2;

/** Most modes of a `modal` layer. */
export const SFX_MAX_MODES = 6;

/** Lowest sample rate `renderSfx` accepts, Hz. */
export const SFX_MIN_SAMPLE_RATE = 8000;
/** Highest sample rate `renderSfx` accepts, Hz. */
export const SFX_MAX_SAMPLE_RATE = 192000;

/** Each grain's pitch moves up to this many semitones up or down from the layer's pitch. */
export const SFX_GRAIN_PITCH_SEMITONES = 3;

/** Q of the two `kazoo` formant band-passes. */
export const SFX_KAZOO_FORMANT_Q = 5;

/** Second `kazoo` formant as a multiple of `formantHz`. */
export const SFX_KAZOO_SECOND_FORMANT = 2.4;

/** Default filter Q (Butterworth). */
export const SFX_DEFAULT_Q = 0.707;

/** Time a `sustainLevel` below 1 takes to settle after the attack peak, ms (avoids a click). */
export const SFX_SUSTAIN_SETTLE_MS = 5;

/** Oscillators, modes and filters stay below this fraction of the sample rate. */
export const SFX_NYQUIST_FRACTION = 0.45;

/** Accepted `SfxVariation.pitchScale` range. */
export const SFX_PITCH_SCALE_RANGE: readonly [number, number] = [0.25, 4];
/** Accepted `SfxVariation.decayScale` range. */
export const SFX_DECAY_SCALE_RANGE: readonly [number, number] = [0.1, 4];
/** Accepted `SfxVariation.gainDb` range. */
export const SFX_VARIATION_GAIN_DB_RANGE: readonly [number, number] = [-60, 24];
