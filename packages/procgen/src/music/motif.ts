/**
 * The Motif (M15 contract §7.3 Motif): 4–8 notes over 1–2 bars as scale degrees, written over
 * the first chords of the first section. `motif_placement.ts` places it, and its variations, in
 * each phrase.
 *
 * @module
 */

import type { SeededRandom } from "../../../core/src/random/seeded_random.ts";
import { type IntervalClass, intervalClass } from "./interval_shares.ts";
import { approaching, pickNext } from "./melody_walk.ts";
import { DEFAULT_LAYER_DENSITY, LEAP_MAX_SEMITONES } from "./music_constants.ts";
import type { MotifNote, MusicStyle, ScaleName } from "./music_types.ts";
import { type BarRhythm, drawBarRhythm, isStrongInPhrase, type RhythmNote } from "./rhythm.ts";
import { type Chord, isChordTone, SCALES } from "./theory.ts";

/** Fewest and most Motif notes. */
const MOTIF_MIN_NOTES = 4;
const MOTIF_MAX_NOTES = 8;
/** Motif degrees sound from a major third below the tonic to a sixth above it (TUNED). */
const MOTIF_LOW_SEMITONES = -4;
const MOTIF_HIGH_SEMITONES = 9;
/** Pitch lines drawn for the Motif; the one nearest the style's interval shares wins (TUNED). */
const MOTIF_PITCH_ATTEMPTS = 24;
/** Attempts at a rhythm with 4–8 notes before the fixed fallback. */
const RHYTHM_ATTEMPTS = 8;

/** The semitones above the tonic of scale degree `degree` (negative below it). */
export function degreeSemitones(scale: ScaleName, degree: number): number {
  const steps = SCALES[scale];
  const octave = Math.floor(degree / steps.length);
  return steps[degree - octave * steps.length] + 12 * octave;
}

/** A generated Motif and the bars it spans. */
export interface MotifResult {
  readonly motif: readonly MotifNote[];
  readonly bars: number;
}

/**
 * Draws the Motif from `random`: its bars (1 or 2), a rhythm of 4–8 notes, then
 * `MOTIF_PITCH_ATTEMPTS` pitch lines by the melodic walk, keeping the one whose interval shares
 * come closest to the style's (the Motif recurs in every phrase, so its intervals weigh most).
 * Notes on strong positions are tones of `chords[bar]` (chords relative to the tonic, built on C).
 * Independent of the key.
 */
export function generateMotif(
  random: SeededRandom,
  style: MusicStyle,
  scale: ScaleName,
  chords: readonly Chord[],
): MotifResult {
  const bars = random.int(1, 2);
  const rhythm = drawMotifRhythm(random, style, bars);
  const degrees: number[] = [];
  for (let d = -2 * SCALES[scale].length; d <= 2 * SCALES[scale].length; d++) {
    const semitones = degreeSemitones(scale, d);
    if (semitones >= MOTIF_LOW_SEMITONES && semitones <= MOTIF_HIGH_SEMITONES) degrees.push(d);
  }
  const all = degrees.map((d) => degreeSemitones(scale, d));
  let best: number[] = [];
  let bestScore = Infinity;
  for (let attempt = 0; attempt < MOTIF_PITCH_ATTEMPTS; attempt++) {
    const line = drawPitchLine(random, style, rhythm, chords, all);
    const score = shareDistance(line, style.melody);
    if (score < bestScore) {
      bestScore = score;
      best = line;
    }
  }
  const motif = rhythm.map((note, i) => ({
    degree: degrees[all.indexOf(best[i])],
    beat: note.beat,
    length: note.length,
  }));
  return { motif, bars };
}

/** One pitch line (semitones from the tonic) over `rhythm` by the melodic walk. */
function drawPitchLine(
  random: SeededRandom,
  style: MusicStyle,
  rhythm: readonly RhythmNote[],
  chords: readonly Chord[],
  all: readonly number[],
): number[] {
  // Plain draws by the style's shares: steering a line this short would force leaps into it.
  const targets = [style.melody.stepwise, style.melody.thirds, style.melody.leaps];
  const line: number[] = [];
  const poolAt = (note: RhythmNote) => {
    const chord = chords[Math.min(chords.length - 1, Math.floor(note.beat / style.beatsPerBar))];
    const tones = all.filter((s) => isChordTone(chord, s));
    const strong = isStrongInPhrase(note.beat, note.length, style.beatsPerBar);
    return { pool: strong && tones.length > 0 ? tones : all, strong };
  };
  rhythm.forEach((note, i) => {
    const { pool } = poolAt(note);
    const after = rhythm[i + 1] === undefined ? undefined : poolAt(rhythm[i + 1]);
    const landing = after?.strong === true ? after.pool : [];
    const previous = line[line.length - 1];
    if (previous === undefined) {
      // The Motif starts on or above the tonic.
      const upper = pool.filter((s) => s >= 0);
      line.push(random.pick(upper.length > 0 ? upper : pool));
    } else {
      const candidates = approaching(pool.filter((s) => s !== previous), landing);
      const wanted = random.weightedIndex(targets) as IntervalClass;
      line.push(pickNext(previous, candidates, wanted, random));
    }
  });
  return line;
}

/** How far a line's interval shares are from the style's; a leap beyond a fifth costs a lot. */
function shareDistance(line: readonly number[], melody: MusicStyle["melody"]): number {
  const counts = [0, 0, 0];
  let beyondFifth = 0;
  for (let i = 1; i < line.length; i++) {
    const interval = line[i] - line[i - 1];
    counts[intervalClass(interval)]++;
    if (Math.abs(interval) > LEAP_MAX_SEMITONES) beyondFifth++;
  }
  const total = Math.max(1, line.length - 1);
  const targets = [melody.stepwise, melody.thirds, melody.leaps];
  return counts.reduce((sum, count, c) => sum + Math.abs(count / total - targets[c]), 0) +
    beyondFifth;
}

function drawMotifRhythm(random: SeededRandom, style: MusicStyle, bars: number): RhythmNote[] {
  const density = style.layers.melody?.density ?? DEFAULT_LAYER_DENSITY;
  const beatsPerBar = style.beatsPerBar;
  for (let attempt = 0; attempt < RHYTHM_ATTEMPTS; attempt++) {
    const notes: RhythmNote[] = [];
    for (let bar = 0; bar < bars; bar++) {
      const rhythm: BarRhythm = drawBarRhythm(
        random,
        beatsPerBar,
        density,
        style.melody.syncopation,
      );
      for (const note of rhythm) {
        notes.push({ beat: note.beat + bar * beatsPerBar, length: note.length });
      }
    }
    if (notes.length >= MOTIF_MIN_NOTES && notes.length <= MOTIF_MAX_NOTES) return notes;
  }
  // One bar of 8ths, or two bars of quarters: 6 or 8 notes either way.
  const fallback: RhythmNote[] = [];
  const step = bars === 1 ? 0.5 : 1;
  for (let beat = 0; beat < bars * beatsPerBar; beat += step) fallback.push({ beat, length: step });
  return fallback;
}
