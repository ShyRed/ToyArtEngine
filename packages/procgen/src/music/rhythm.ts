/**
 * Lead rhythms (M15 contract §7.3 Rhythm): bars of quarters and 8ths, a syncopation on the "and"
 * of 2 or 4 by the style's chance (no onset on the beat, one on its "and"), rest bars, and the
 * mutation the variation rule applies to a phrase.
 *
 * @module
 */

import type { SeededRandom } from "../../../core/src/random/seeded_random.ts";

/** One note of a bar rhythm; `beat` counts straight 8ths from the bar start. */
export interface RhythmNote {
  readonly beat: number;
  /** 0.5 (an 8th) or 1 (a quarter). */
  readonly length: number;
}

/** A bar's rhythm; empty for a rest bar. */
export type BarRhythm = readonly RhythmNote[];

/** Beats (0-based) whose "and" may carry a syncopation: the "and" of 2 and of 4. */
export function syncopationBeats(beatsPerBar: number): number[] {
  return [1, 3].filter((beat) => beat < beatsPerBar);
}

/**
 * Draws one bar: each beat is a quarter or two 8ths (8ths with chance `density`); with chance
 * `syncopation` one "and" of 2 or 4 is syncopated instead: no onset on the beat, a note on its
 * "and" held to the next "and" (a quarter) when the bar goes on, else an 8th. Draw order: the
 * syncopation chance, its beat, then one draw per remaining beat.
 */
export function drawBarRhythm(
  random: SeededRandom,
  beatsPerBar: number,
  density: number,
  syncopation: number,
): BarRhythm {
  const candidates = syncopationBeats(beatsPerBar);
  const syncopated = random.chance(syncopation) && candidates.length > 0
    ? random.pick(candidates)
    : -1;
  const notes: RhythmNote[] = [];
  for (let beat = 0; beat < beatsPerBar; beat++) {
    if (beat === syncopated) {
      if (beat + 1 < beatsPerBar) {
        notes.push({ beat: beat + 0.5, length: 1 }, { beat: beat + 1.5, length: 0.5 });
        beat++;
      } else {
        notes.push({ beat: beat + 0.5, length: 0.5 });
      }
      continue;
    }
    if (random.chance(density)) {
      notes.push({ beat, length: 0.5 }, { beat: beat + 0.5, length: 0.5 });
    } else {
      notes.push({ beat, length: 1 });
    }
  }
  return notes;
}

/** True when the bar has a syncopation: an onset on the "and" of 2 or 4 without one on the beat. */
export function isSyncopated(bar: BarRhythm, beatsPerBar: number): boolean {
  return syncopationBeats(beatsPerBar).some((beat) =>
    bar.some((note) => note.beat === beat + 0.5) && !bar.some((note) => note.beat === beat)
  );
}

/**
 * True for a strong position: beats 1 and 3 (0 and 2) and a syncopated note held over the next
 * beat. Strong lead notes are chord tones (§7.3 Melody).
 */
export function isStrong(note: RhythmNote): boolean {
  if (note.beat === 0 || note.beat === 2) return true;
  return note.beat % 1 === 0.5 && note.length === 1;
}

/** {@link isStrong} for a note `beat` beats into a phrase of `beatsPerBar` bars. */
export function isStrongInPhrase(beat: number, length: number, beatsPerBar: number): boolean {
  return isStrong({ beat: beat - Math.floor(beat / beatsPerBar) * beatsPerBar, length });
}

/**
 * A different rhythm for the same bar: the first quarter on a beat splits into two 8ths, or, when
 * the bar has none, the first two 8ths on a beat merge into a quarter. A syncopated figure stays.
 * A rest bar stays a rest bar.
 */
export function mutateBarRhythm(bar: BarRhythm): BarRhythm {
  const quarter = bar.findIndex((note) => note.length === 1 && note.beat % 1 === 0);
  if (quarter >= 0) {
    const { beat } = bar[quarter];
    return [
      ...bar.slice(0, quarter),
      { beat, length: 0.5 },
      { beat: beat + 0.5, length: 0.5 },
      ...bar.slice(quarter + 1),
    ];
  }
  const pair = bar.findIndex((note, i) =>
    note.beat % 1 === 0 && note.length === 0.5 && bar[i + 1]?.beat === note.beat + 0.5 &&
    bar[i + 1]?.length === 0.5
  );
  if (pair < 0) return bar;
  return [...bar.slice(0, pair), { beat: bar[pair].beat, length: 1 }, ...bar.slice(pair + 2)];
}
