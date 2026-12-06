/**
 * Music theory of the sequencer (M15 contract §7.2): note names, scales, MIDI note numbers and
 * roman-numeral chords. Pure helpers; pitch classes are 0..11 from C.
 *
 * @module
 */

import type { NoteName, ScaleName } from "./music_types.ts";

/** Every note name a key may use, sharps and flats. */
export const NOTE_NAMES: readonly NoteName[] = [
  "C",
  "C#",
  "Db",
  "D",
  "D#",
  "Eb",
  "E",
  "F",
  "F#",
  "Gb",
  "G",
  "G#",
  "Ab",
  "A",
  "A#",
  "Bb",
  "B",
];

/** The pitch class (0..11 from C) of each note name. */
export const PITCH_CLASSES: Readonly<Record<NoteName, number>> = {
  C: 0,
  "C#": 1,
  Db: 1,
  D: 2,
  "D#": 3,
  Eb: 3,
  E: 4,
  F: 5,
  "F#": 6,
  Gb: 6,
  G: 7,
  "G#": 8,
  Ab: 8,
  A: 9,
  "A#": 10,
  Bb: 10,
  B: 11,
};

/** The scales as semitones above the root, ascending within one octave. */
export const SCALES: Readonly<Record<ScaleName, readonly number[]>> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  majorPentatonic: [0, 2, 4, 7, 9],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  naturalMinor: [0, 2, 3, 5, 7, 8, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  phrygianDominant: [0, 1, 4, 5, 7, 8, 10],
};

/** Every scale name. */
export const SCALE_NAMES: readonly ScaleName[] = Object.keys(SCALES) as ScaleName[];

/** The seven-note scale whose degrees roman numerals count (a pentatonic counts its major). */
const NUMERAL_SCALES: Readonly<Record<ScaleName, readonly number[]>> = {
  ...SCALES,
  majorPentatonic: SCALES.major,
};

/** The major scale: accidentals in roman numerals alter its degrees (`bVII` is a minor 7th up). */
const MAJOR = SCALES.major;

/** Spelling of the 12 pitch classes in chord symbols, with sharps and with flats. */
const SHARP_SPELLING = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_SPELLING = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

/** Keys spelled with flats in chord symbols (F and every key named with a flat). */
const FLAT_KEYS: readonly NoteName[] = ["F", "Bb", "Eb", "Ab", "Db", "Gb"];

/**
 * MIDI note number of `name` in `octave` (scientific pitch: C4 = 60, A4 = 69). Octave −1..9; the
 * result is not range-checked.
 */
export function noteNumber(name: NoteName, octave: number): number {
  return 12 * (octave + 1) + PITCH_CLASSES[name];
}

/** Frequency of a MIDI note, Hz (A4 = 69 = 440 Hz, equal temperament). */
export function noteHz(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12);
}

/** Every MIDI note of `scale` on `key` from `low` to `high`, both inclusive, ascending. */
export function scaleNotes(key: NoteName, scale: ScaleName, low: number, high: number): number[] {
  const classes = new Set(SCALES[scale].map((step) => (step + PITCH_CLASSES[key]) % 12));
  const notes: number[] = [];
  for (let note = Math.max(0, low); note <= Math.min(127, high); note++) {
    if (classes.has(note % 12)) notes.push(note);
  }
  return notes;
}

/** A chord a roman numeral names in a key. */
export interface Chord {
  /** The numeral as written (`V7`, `bVII`, `IVmaj7`). */
  readonly roman: string;
  /** Chord symbol with the key's spelling (`G7`, `Bb`, `Fmaj7`, `Am`, `Bdim`). */
  readonly symbol: string;
  /** Pitch class of the root, 0..11. */
  readonly root: number;
  /** Semitones above the root, ascending, the root's 0 first. */
  readonly intervals: readonly number[];
  /** Pitch classes of the chord tones in the order of `intervals`. */
  readonly pitchClasses: readonly number[];
}

const NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII"];
const ROMAN =
  /^(b|#)?(VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i)(°|o|\+)?(maj7|7|6|sus2|sus4|add9)?$/;

/** Chord shapes by quality and extension, and their symbol suffixes. */
const SHAPES: Readonly<Record<string, { intervals: readonly number[]; suffix: string }>> = {
  "major": { intervals: [0, 4, 7], suffix: "" },
  "minor": { intervals: [0, 3, 7], suffix: "m" },
  "dim": { intervals: [0, 3, 6], suffix: "dim" },
  "aug": { intervals: [0, 4, 8], suffix: "aug" },
  "major7": { intervals: [0, 4, 7, 10], suffix: "7" },
  "minor7": { intervals: [0, 3, 7, 10], suffix: "m7" },
  "dim7": { intervals: [0, 3, 6, 9], suffix: "dim7" },
  "aug7": { intervals: [0, 4, 8, 10], suffix: "aug7" },
  "majormaj7": { intervals: [0, 4, 7, 11], suffix: "maj7" },
  "minormaj7": { intervals: [0, 3, 7, 11], suffix: "m(maj7)" },
  "major6": { intervals: [0, 4, 7, 9], suffix: "6" },
  "minor6": { intervals: [0, 3, 7, 9], suffix: "m6" },
  "majorsus2": { intervals: [0, 2, 7], suffix: "sus2" },
  "majorsus4": { intervals: [0, 5, 7], suffix: "sus4" },
  "majoradd9": { intervals: [0, 4, 7, 14], suffix: "add9" },
  "minoradd9": { intervals: [0, 3, 7, 14], suffix: "m(add9)" },
};

/**
 * The chord `roman` names in `key` and `scale`, or undefined when the numeral is not understood.
 *
 * - The numeral without an accidental is the scale's own degree (a pentatonic counts its major
 *   scale); `b` or `#` alters the major scale's degree, so `bVII` is a minor 7th above the key in
 *   every scale.
 * - Upper case is a major triad, lower case minor; `°` (or `o`) diminished, `+` augmented.
 * - Extensions: `7` (a minor 7th: `V7` dominant, `ii7` minor, `vii°7` diminished), `maj7`, `6`,
 *   `sus2`, `sus4` (major numerals) and `add9`.
 */
export function parseChord(roman: string, key: NoteName, scale: ScaleName): Chord | undefined {
  const match = ROMAN.exec(roman);
  if (match === null) return undefined;
  const [, accidental, numeral, alteration, extension] = match;
  const degree = NUMERALS.indexOf(numeral.toUpperCase());
  const upper = numeral === numeral.toUpperCase();
  const step = accidental === undefined
    ? NUMERAL_SCALES[scale][degree]
    : MAJOR[degree] + (accidental === "b" ? -1 : 1);
  let quality = upper ? "major" : "minor";
  if (alteration === "°" || alteration === "o") quality = "dim";
  if (alteration === "+") quality = "aug";
  const shape = SHAPES[quality + (extension ?? "")];
  if (shape === undefined) return undefined;
  const keyClass = PITCH_CLASSES[key];
  const root = ((keyClass + step) % 12 + 12) % 12;
  const spelling = FLAT_KEYS.includes(key) ? FLAT_SPELLING : SHARP_SPELLING;
  const suffix = quality === "dim" && extension === "7" ? "dim7" : shape.suffix;
  return {
    roman,
    symbol: spelling[root] + suffix,
    root,
    intervals: shape.intervals,
    pitchClasses: shape.intervals.map((interval) => (root + interval) % 12),
  };
}

/** Like {@link parseChord}, but throws a RangeError for a numeral it does not understand. */
export function chordOf(roman: string, key: NoteName, scale: ScaleName): Chord {
  const chord = parseChord(roman, key, scale);
  if (chord === undefined) {
    throw new RangeError(
      `"${roman}" is not a roman-numeral chord (I..VII, ii, bVII, V7, IVmaj7, vii°, ...)`,
    );
  }
  return chord;
}

/** True when MIDI note `note` is one of the chord's tones. */
export function isChordTone(chord: Chord, note: number): boolean {
  return chord.pitchClasses.includes(((note % 12) + 12) % 12);
}

/**
 * Semitones from the root to the chord's fifth: the interval of 6, 7 or 8 it holds (a diminished,
 * perfect or augmented fifth), else 7.
 */
export function chordFifth(chord: Chord): number {
  for (const interval of chord.intervals) {
    if (interval >= 6 && interval <= 8) return interval;
  }
  return 7;
}

/** The chord's tones from `low` to `high`, both inclusive, ascending. */
export function chordNotes(chord: Chord, low: number, high: number): number[] {
  const notes: number[] = [];
  for (let note = Math.max(0, low); note <= Math.min(127, high); note++) {
    if (isChordTone(chord, note)) notes.push(note);
  }
  return notes;
}

/** `note` moved by octaves into `low..high` (unchanged when the span is under an octave and it misses). */
export function foldIntoRange(note: number, low: number, high: number): number {
  let folded = note;
  while (folded < low && folded + 12 <= high) folded += 12;
  while (folded > high && folded - 12 >= low) folded -= 12;
  return folded;
}
