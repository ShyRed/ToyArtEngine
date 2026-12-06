/**
 * The numbers of the procedural sequencer and the music data checks (M15 contract §3.2, §7).
 * TUNED values are chosen by ear and live here only.
 *
 * @module
 */

import type { MusicLayerName } from "./music_types.ts";

/** The six standard Music Layers in score order (§3.3). */
export const STANDARD_LAYERS: readonly MusicLayerName[] = [
  "base",
  "rhythm",
  "melody",
  "sparkle",
  "tension",
  "world",
];

/** Default intensity thresholds of the six standard Music Layers (§3.3). */
export const DEFAULT_LAYER_THRESHOLDS: Readonly<Record<MusicLayerName, number | null>> = Object
  .freeze({ base: 0, rhythm: 0.2, melody: 0.4, sparkle: 0.6, tension: 0.8, world: null });

/** Most notes in one Music Section, every layer together (§3.2; the audio runtime uses the same). */
export const MUSIC_MAX_NOTES_PER_SECTION = 8192;

/** Bars of one pattern: harmony and patterns repeat every 4 bars (§7.3 Structure). */
export const PATTERN_BARS = 4;

/** Bars between two variations (§7.3 Variation). */
export const VARIATION_BARS = 8;

/** Default note density of a style layer (§7.1). */
export const DEFAULT_LAYER_DENSITY = 0.6;

/** Bass notes stay in C2–C3 (§7.3 Ranges). */
export const BASS_LOW = 36;
/** Highest bass note (C3). */
export const BASS_HIGH = 48;

/** Pad chords are voiced from this note upwards (TUNED: below the lead, above the bass). */
export const PAD_VOICING_LOW = 53;
/** Highest pad note of a voicing. */
export const PAD_VOICING_HIGH = 72;

/** Plucked chops sit in this register (TUNED). */
export const CHOP_LOW = 55;
/** Highest chop note. */
export const CHOP_HIGH = 70;

/** The tension ostinato starts on the chord root at or above this note (TUNED). */
export const OSTINATO_LOW = 60;

/** Chance that the last bar of a lead phrase rests (TUNED; at most one rest bar per 4, §7.3). */
export const REST_BAR_CHANCE = 0.2;

/**
 * Most a melody interval class's running share may drift from the style's before the sequencer
 * picks the most-needed class instead of drawing one (TUNED; keeps §7.3 Melody's ±0.1).
 */
export const INTERVAL_SHARE_SLACK = 0.01;

/** Interval classes, semitones: stepwise ≤ 2, thirds 3–4, leaps above (≤ 7 is a fifth). */
export const STEP_MAX_SEMITONES = 2;
/** Largest third, semitones. */
export const THIRD_MAX_SEMITONES = 4;
/** Largest leap the sequencer draws (a fifth); larger leaps happen only when nothing else fits. */
export const LEAP_MAX_SEMITONES = 7;

/** Base velocities of the parts before humanizing (TUNED). */
export const VELOCITY = {
  lead: 0.8,
  leadAccent: 0.9,
  pad: 0.45,
  bass: 0.75,
  kick: 0.85,
  snare: 0.7,
  shaker: 0.45,
  fill: 0.7,
  chop: 0.55,
  sparkle: 0.6,
  ostinato: 0.6,
} as const;
