/**
 * The internal model the sequencer builds a song from (M15 contract §7.3): the plan (key, scale,
 * lead window, chords per section) and raw notes before swing and humanizing.
 *
 * @module
 */

import type { MotifNote, MusicStyle, NoteName, ScaleName } from "./music_types.ts";
import type { Chord } from "./theory.ts";

/** A note before swing and humanizing; `beat` counts straight 8ths from the section start. */
export interface RawNote {
  readonly beat: number;
  readonly length: number;
  readonly note: number;
  readonly velocity: number;
  readonly instrument: string;
}

/** One Music Section of the song: its chords and successor. */
export interface SectionPlan {
  readonly name: string;
  /** The progression's roman numerals (4, one per bar of a pattern). */
  readonly romans: readonly string[];
  /** The chord of each bar of the section (the progression repeated every 4 bars). */
  readonly chords: readonly Chord[];
  /** The section after this one (`form` order, wrapping to its first entry). */
  readonly next: string;
}

/** Everything the parts of a song share. */
export interface SongPlan {
  readonly style: MusicStyle;
  readonly seed: number;
  readonly key: NoteName;
  readonly scale: ScaleName;
  readonly beatsPerBar: number;
  readonly sectionBars: number;
  /** The Motif, as scale degrees from `tonic`. */
  readonly motif: readonly MotifNote[];
  /** Bars the Motif spans (1 or 2). */
  readonly motifBars: number;
  /** The MIDI note of scale degree 0 for the lead. */
  readonly tonic: number;
  /** The lead's notes stay in `low..high` (at most `rangeSemitones` apart). */
  readonly window: { readonly low: number; readonly high: number };
  /** Every distinct section, in `form` order; the first holds the Motif statement. */
  readonly sections: readonly SectionPlan[];
}

/** The lead of a section, with the highest lead note of each bar (sparkle stays above it). */
export interface LeadPart {
  readonly notes: readonly RawNote[];
  /** Highest lead note per bar, or undefined for a rest bar. */
  readonly barHighs: readonly (number | undefined)[];
}

/** The four things a variation may mutate every 8 bars (§7.3 Variation). */
export type VariationAspect = "leadRhythm" | "sparklePattern" | "chordVoicing" | "percussionFill";
