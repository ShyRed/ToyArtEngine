/**
 * Placing the Motif in a phrase (M15 contract §7.3 Motif): as written in the song's first phrase,
 * varied (transposed to the chord, rhythm displaced or inverted) at the start of every later one,
 * with strong notes on chord tones, inside the lead window and near the note before it.
 *
 * @module
 */

import { intervalClass } from "./interval_shares.ts";
import { nearest } from "./melody_walk.ts";
import { degreeSemitones } from "./motif.ts";
import type { ScaleName } from "./music_types.ts";
import { isStrongInPhrase } from "./rhythm.ts";
import type { SongPlan } from "./song_parts.ts";
import { type Chord, chordNotes, isChordTone, scaleNotes, SCALES } from "./theory.ts";

/**
 * Cost of a placed Motif note outside the lead window, in semitones of jump from the previous
 * note (TUNED): a note or two moved inside beats a big leap into the phrase.
 */
const OUTSIDE_COST = 3;
/** Cost of each Motif interval a transposition moves to another class, in semitones of jump (TUNED). */
const CLASS_CHANGE_COST = 2;

/** How a later phrase restates the Motif. */
export type MotifVariation = "transpose" | "invert" | "displace";

/**
 * The variations a song can use: displacement by half a bar needs an even bar, and inversion a
 * seven-note scale (a pentatonic's uneven steps would turn its steps into thirds).
 */
export function motifVariations(beatsPerBar: number, scale: ScaleName): MotifVariation[] {
  const variations: MotifVariation[] = ["transpose"];
  if (SCALES[scale].length === 7) variations.push("invert");
  if (beatsPerBar % 2 === 0) variations.push("displace");
  return variations;
}

/** A Motif note placed as a MIDI note. */
export interface PlacedNote {
  readonly beat: number;
  readonly length: number;
  readonly note: number;
}

/**
 * The Motif as MIDI notes over `chords` (the phrase's first bars), varied by `variation`
 * (`undefined` states it as written), following `previous` (the lead note before it, if any):
 * `transpose` moves it by up to 3 scale steps so its first note is a tone of the first chord,
 * `invert` mirrors its degrees around the first, `displace` starts it half a bar later (notes past
 * its bars drop). Strong notes that are not chord tones move to the nearest chord tone. The whole
 * then moves by octaves to fit the lead window and start near `previous` (transposition picks its
 * step the same way); a note still outside moves to the nearest allowed note inside.
 */
export function placeMotif(
  plan: SongPlan,
  chords: readonly Chord[],
  variation: MotifVariation | undefined,
  previous: number | undefined,
): PlacedNote[] {
  const { scale, beatsPerBar, motifBars } = plan;
  const degrees = plan.motif.map((note) => note.degree);
  let beats = plan.motif.map((note) => ({ beat: note.beat, length: note.length }));
  if (variation === "transpose") {
    const shifts = [0, 1, -1, 2, -2, 3, -3].filter((shift) =>
      isChordTone(chords[0], plan.tonic + degreeSemitones(scale, degrees[0] + shift))
    );
    let best: PlacedNote[] | undefined;
    let bestScore = Infinity;
    for (const shift of shifts.length === 0 ? [0] : shifts) {
      const placed = fitWindow(
        plan,
        voice(plan, chords, degrees.map((d) => d + shift), beats),
        previous,
      );
      const score = placementScore(placed, plan.window, previous) +
        CLASS_CHANGE_COST * classChanges(degrees, degrees.map((d) => d + shift), scale) +
        Math.abs(shift) * 0.01;
      if (score < bestScore) {
        bestScore = score;
        best = placed;
      }
    }
    return settle(plan, chords, best ?? []);
  }
  let varied = degrees;
  if (variation === "invert") {
    varied = degrees.map((d) => 2 * degrees[0] - d);
  } else if (variation === "displace") {
    const span = motifBars * beatsPerBar;
    const offset = beatsPerBar / 2;
    const kept = beats.map((b, i) => ({
      beat: b.beat + offset,
      length: b.length,
      degree: degrees[i],
    }))
      .filter((b) => b.beat < span);
    beats = kept.map((b) => ({ beat: b.beat, length: Math.min(b.length, span - b.beat) }));
    varied = kept.map((b) => b.degree);
  }
  return settle(plan, chords, fitWindow(plan, voice(plan, chords, varied, beats), previous));
}

/** How many of the line's intervals change class (step, third, leap) between two degree lines. */
function classChanges(from: readonly number[], to: readonly number[], scale: ScaleName): number {
  let changes = 0;
  for (let i = 1; i < from.length; i++) {
    const before = degreeSemitones(scale, from[i]) - degreeSemitones(scale, from[i - 1]);
    const after = degreeSemitones(scale, to[i]) - degreeSemitones(scale, to[i - 1]);
    if (intervalClass(before) !== intervalClass(after)) changes++;
  }
  return changes;
}

/** Degrees as MIDI notes over the chords; strong notes snap to the nearest chord tone. */
function voice(
  plan: SongPlan,
  chords: readonly Chord[],
  degrees: readonly number[],
  beats: readonly { readonly beat: number; readonly length: number }[],
): PlacedNote[] {
  return degrees.map((d, i) => {
    const chord = chordAt(plan, chords, beats[i].beat);
    let note = plan.tonic + degreeSemitones(plan.scale, d);
    if (
      isStrongInPhrase(beats[i].beat, beats[i].length, plan.beatsPerBar) &&
      !isChordTone(chord, note)
    ) {
      note = nearest(chordNotes(chord, note - 6, note + 6), note);
    }
    return { ...beats[i], note };
  });
}

function chordAt(plan: SongPlan, chords: readonly Chord[], beat: number): Chord {
  return chords[Math.min(chords.length - 1, Math.floor(beat / plan.beatsPerBar))];
}

/** Notes outside the window count heavily; then the distance of the first note from `previous`. */
function placementScore(
  notes: readonly PlacedNote[],
  window: { readonly low: number; readonly high: number },
  previous: number | undefined,
): number {
  const outside = notes.filter((n) => n.note < window.low || n.note > window.high).length;
  const jump = previous === undefined || notes.length === 0
    ? 0
    : Math.abs(notes[0].note - previous);
  return outside * OUTSIDE_COST + jump;
}

/** The notes moved by the whole octave (−24..24) that scores best. */
function fitWindow(
  plan: SongPlan,
  notes: readonly PlacedNote[],
  previous: number | undefined,
): PlacedNote[] {
  let best: PlacedNote[] = [...notes];
  let bestScore = Infinity;
  for (const shift of [0, -12, 12, -24, 24]) {
    const moved = notes.map((n) => ({ ...n, note: n.note + shift }));
    const score = placementScore(moved, plan.window, previous);
    if (score < bestScore) {
      bestScore = score;
      best = moved;
    }
  }
  return best;
}

/** Moves any note still outside the window to the nearest allowed note inside it. */
function settle(
  plan: SongPlan,
  chords: readonly Chord[],
  notes: readonly PlacedNote[],
): PlacedNote[] {
  const { low, high } = plan.window;
  const scalePool = scaleNotes(plan.key, plan.scale, low, high);
  return notes.map((n) => {
    if (n.note >= low && n.note <= high) return n;
    const strong = isStrongInPhrase(n.beat, n.length, plan.beatsPerBar);
    const pool = strong ? chordNotes(chordAt(plan, chords, n.beat), low, high) : scalePool;
    return { ...n, note: nearest(pool, n.note) };
  });
}
