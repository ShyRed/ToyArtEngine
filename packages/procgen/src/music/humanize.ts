/**
 * Humanizing (M15 contract §7.3 Humanize): swing moves every off-beat 8th to the style's share of
 * the beat, each note gets a timing nudge within ±`timingMs` and a velocity within ±`velocity`
 * (relative), drawn from the layer's own seed so other parts never move.
 *
 * @module
 */

import { songPartRandom } from "./music_seeds.ts";
import type { MusicNote, MusicStyle } from "./music_types.ts";
import type { RawNote } from "./song_parts.ts";

/** Quietest velocity a humanized note keeps. */
const MIN_VELOCITY = 0.05;

/**
 * A straight beat position with swing applied: within each beat, the first half stretches to
 * `swing` of the beat and the second half shrinks to the rest (0.5 = straight).
 */
export function swingBeat(beat: number, swing: number): number {
  const whole = Math.floor(beat);
  const fraction = beat - whole;
  const moved = fraction <= 0.5 ? fraction * 2 * swing : swing + (fraction - 0.5) * 2 * (1 - swing);
  return whole + moved;
}

/** Rounds to `digits` decimals (keeps the note list short and readable). */
function round(value: number, digits: number): number {
  const scale = Math.pow(10, digits);
  return Math.round(value * scale) / scale;
}

/**
 * The notes of one layer of one section, swung and humanized, sorted by beat (then instrument
 * and note). Draws two numbers per note (nudge, then velocity) in that order.
 */
export function humanizeLayer(
  notes: readonly RawNote[],
  style: MusicStyle,
  songSeed: number,
  section: string,
  layer: string,
): MusicNote[] {
  const sorted = [...notes].sort((a, b) =>
    a.beat - b.beat || compare(a.instrument, b.instrument) || a.note - b.note
  );
  const random = songPartRandom(songSeed, "humanize", section, layer);
  const { timingMs, velocity } = style.humanize;
  return sorted.map((note) => {
    const start = swingBeat(note.beat, style.swing);
    const end = swingBeat(note.beat + note.length, style.swing);
    const nudge = round(random.range(-timingMs, timingMs), 2);
    const scale = 1 + random.range(-velocity, velocity);
    const out: MusicNote = {
      beat: round(start, 6),
      length: round(end - start, 6),
      note: note.note,
      velocity: round(Math.min(1, Math.max(MIN_VELOCITY, note.velocity * scale)), 3),
      instrument: note.instrument,
      nudgeMs: nudge,
    };
    return out;
  });
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
