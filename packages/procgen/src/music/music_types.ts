/**
 * Types of procedural and adaptive music (M15 contract §3.1, §6.1, §7.1; ADR 0098): Music Scores
 * with their Music Layers, Music Sections and note events, Toy Instruments, Music Styles and the
 * songs the sequencer generates. Types only: `@toyart/procgen` exports them with `export type`, so
 * eager code can type option bags, and `@toyart/audio` plays them without importing procgen code.
 *
 * @module
 */

import type { SfxPreset } from "../sfx/sfx_types.ts";

/** One note event; times in beats from the start of its Music Section. */
export interface MusicNote {
  /** Start, beats from the section start (swing applied), ≥ 0 and < the section's length. */
  readonly beat: number;
  /** Length in beats (> 0); percussive instruments ring out regardless. */
  readonly length: number;
  /** MIDI note number 0..127; for a drum kit the General MIDI percussion key. */
  readonly note: number;
  /** 0..1 (MIDI velocity / 127). */
  readonly velocity: number;
  /** Toy Instrument name (`TOY_INSTRUMENTS` or a Game instrument). */
  readonly instrument: string;
  /** Humanize offset, ms (−50..50), added after the beat → time mapping. */
  readonly nudgeMs?: number;
}

/** A Music Layer of a score. */
export interface MusicLayerSpec {
  /** camelCase, unique in the score (`base`, `rhythm`, `melody`, `sparkle`, `tension`, `world`). */
  readonly name: string;
  /** Intensity at which the layer enters (0..1); null = only through `setLayer` overrides. */
  readonly threshold: number | null;
  /** Layer gain, dB (−60..12, default 0). */
  readonly gainDb?: number;
}

/** A Music Section: bars of stems and/or notes per layer. */
export interface MusicSectionSpec {
  /** Unique in the score (letters, digits, `-`, `_`). */
  readonly name: string;
  /** Length in bars, 1..256. */
  readonly bars: number;
  /** Section that follows; default this section (loops); null = the score ends after it. */
  readonly next?: string | null;
  /** Layer name → `audio.*` Asset ID of a stem that loops with the section. */
  readonly stems?: Readonly<Record<string, string>>;
  /** Layer name → notes, sorted by `beat`. */
  readonly notes?: Readonly<Record<string, readonly MusicNote[]>>;
}

/** A tempo change at a beat (MIDI). */
export interface MusicTempoChange {
  /** Beat over the whole score, counted in section order from `start`. */
  readonly beat: number;
  readonly bpm: number;
}

/** Adaptive music: Music Layers × Music Sections on one tempo map. */
export interface MusicScore {
  /** `style:<style>#<seed>` for songs, `midi:<asset id>` for MIDI, Game names otherwise. */
  readonly name: string;
  /** Tempo at beat 0, 20..300. */
  readonly bpm: number;
  /** 1..12. */
  readonly beatsPerBar: number;
  /** Sorted by beat; MIDI only (a score with tempo changes has no stems). */
  readonly tempoChanges?: readonly MusicTempoChange[];
  /** 1..8 layers. */
  readonly layers: readonly MusicLayerSpec[];
  /** 1..32 sections. */
  readonly sections: readonly MusicSectionSpec[];
  /** First section; default `sections[0].name`. */
  readonly start?: string;
}

/** The pieces of a Toy Instrument drum kit. */
export type DrumPiece =
  | "kick"
  | "snare"
  | "shaker"
  | "tomLow"
  | "tomHigh"
  | "woodblock"
  | "clap"
  | "triangle";

/** A pitched Toy Instrument: an SFX Preset rendered at Pitch Zones around a base note. */
export interface PitchedToyInstrument {
  readonly kind: "pitched";
  /** camelCase, unique among instruments. */
  readonly name: string;
  readonly doc: string;
  /** The preset's pitch is `baseNote`; zones render with `pitchScale` 0.25..4 (±24 semitones). */
  readonly preset: SfxPreset;
  /** MIDI note the preset sounds at. */
  readonly baseNote: number;
  /** Playable notes; notes outside fold by octaves into the range. Within baseNote ± 24. */
  readonly range: readonly [number, number];
  /** True for held instruments (kazoo, flute, pad): the note ends at its length with a release. */
  readonly sustain: boolean;
  /** Release fade at the note end, ms (sustain instruments; default 80). */
  readonly releaseMs?: number;
  /** Instrument gain, dB (−60..12, default 0). */
  readonly gainDb?: number;
}

/** A drum kit: one SFX Preset per piece, played by General MIDI percussion key. */
export interface DrumToyInstrument {
  readonly kind: "drums";
  readonly name: string;
  readonly doc: string;
  readonly pieces: Readonly<Record<DrumPiece, SfxPreset>>;
  readonly gainDb?: number;
}

/** A Toy Instrument of the instrument bank. */
export type ToyInstrument = PitchedToyInstrument | DrumToyInstrument;

/** Note names of keys (sharps and flats). */
export type NoteName =
  | "C"
  | "C#"
  | "Db"
  | "D"
  | "D#"
  | "Eb"
  | "E"
  | "F"
  | "F#"
  | "Gb"
  | "G"
  | "G#"
  | "Ab"
  | "A"
  | "A#"
  | "Bb"
  | "B";

/** Scales and modes the sequencer knows. */
export type ScaleName =
  | "major"
  | "majorPentatonic"
  | "lydian"
  | "mixolydian"
  | "dorian"
  | "naturalMinor"
  | "harmonicMinor"
  | "phrygianDominant";

/** The six standard Music Layers (§3.3). */
export type MusicLayerName = "base" | "rhythm" | "melody" | "sparkle" | "tension" | "world";

/** One layer's instruments and threshold in a Music Style. */
export interface StyleLayer {
  /**
   * Instruments by role: base [pad, bass], rhythm [drums, chops], melody [lead],
   * sparkle [countermelody], tension [ostinato], world [alternate lead].
   */
  readonly instruments: readonly string[];
  /** Default from DEFAULT_LAYER_THRESHOLDS. */
  readonly threshold?: number | null;
  /** Layer gain, dB (default 0). */
  readonly gainDb?: number;
  /** 0..1 note density of the layer's patterns (default 0.6). */
  readonly density?: number;
}

/** Style rules of the sequencer (audio-style.md "Tempo, key and scale by mood"). */
export interface MusicStyle {
  /** kebab-case style id, the Audio Feel `musicStyle` value. */
  readonly name: string;
  readonly doc: string;
  /** Tempo range, 40..220. */
  readonly bpm: readonly [number, number];
  readonly beatsPerBar: 3 | 4;
  /** Share of the first 8th of each beat, 0.5 (straight) .. 0.66 (triplet). */
  readonly swing: number;
  /** Timing nudge range, ms (0..30), and relative velocity range (0..0.3). */
  readonly humanize: { readonly timingMs: number; readonly velocity: number };
  readonly keys: readonly NoteName[];
  readonly scales: readonly ScaleName[];
  /** Roman-numeral progressions, one chord per bar, 4 chords each (I, ii, IV, V, vi, bVII, V7, …). */
  readonly progressions: readonly (readonly string[])[];
  /** Section names in order (A, A2, B, A); repeated names reuse the same section. */
  readonly form: readonly string[];
  readonly sectionBars: 8 | 16;
  readonly layers: Readonly<Partial<Record<MusicLayerName, StyleLayer>>>;
  readonly melody: {
    /** Interval shares; they sum to 1 (stepwise 0.7, thirds 0.25, leaps 0.05). */
    readonly stepwise: number;
    readonly thirds: number;
    readonly leaps: number;
    /** Lead range, semitones (≤ 17: an octave plus a fourth). */
    readonly rangeSemitones: number;
    /** Lowest and highest lead note (MIDI). */
    readonly low: number;
    readonly high: number;
    /** Chance of a syncopation on the "and" of 2 or 4 per bar, 0..1. */
    readonly syncopation: number;
  };
}

/** One note of a song's Motif: a scale degree (0 = the key's root) at a beat offset. */
export interface MotifNote {
  readonly degree: number;
  readonly beat: number;
  readonly length: number;
}

/** A generated song: a playable Music Score plus what the sequencer chose. */
export interface MusicSong extends MusicScore {
  readonly style: string;
  readonly seed: number;
  readonly key: NoteName;
  readonly scale: ScaleName;
  /** Chord symbols per bar, per section name. */
  readonly chords: Readonly<Record<string, readonly string[]>>;
  /** The Motif as scale degrees and beat offsets. */
  readonly motif: readonly MotifNote[];
}

/** Overrides for generateSong (a new area keeps the groove of the old one). */
export interface SongOverrides {
  readonly bpm?: number;
  readonly key?: NoteName;
  readonly scale?: ScaleName;
}
