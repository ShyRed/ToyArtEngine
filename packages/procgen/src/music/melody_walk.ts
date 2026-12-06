/**
 * The melodic walk (M15 contract §7.3 Melody): picks the next lead note from a pool by the
 * interval class the shares ask for, falling back to the nearest class that has a candidate.
 * Leaps are drawn up to a fifth; larger leaps happen only when nothing closer is allowed.
 *
 * @module
 */

import type { SeededRandom } from "../../../core/src/random/seeded_random.ts";
import type { IntervalClass } from "./interval_shares.ts";
import { LEAP_MAX_SEMITONES, STEP_MAX_SEMITONES, THIRD_MAX_SEMITONES } from "./music_constants.ts";

/** Smallest and largest size of each interval class the walk draws, semitones. */
const CLASS_SIZES: readonly (readonly [number, number])[] = [
  [1, STEP_MAX_SEMITONES],
  [STEP_MAX_SEMITONES + 1, THIRD_MAX_SEMITONES],
  [THIRD_MAX_SEMITONES + 1, LEAP_MAX_SEMITONES],
];

/** The classes tried when the wanted one has no candidate, nearest first. */
const FALLBACKS: readonly (readonly IntervalClass[])[] = [[0, 1, 2], [1, 0, 2], [2, 1, 0]];

/**
 * The next note after `previous` from `pool` (ascending, never repeating `previous`): a random
 * candidate of the `wanted` class, else of the nearest class with one, else the pool note
 * nearest to `previous`. Draws once from `random` when a class has candidates.
 */
export function pickNext(
  previous: number,
  pool: readonly number[],
  wanted: IntervalClass,
  random: SeededRandom,
): number {
  for (const intervalClass of FALLBACKS[wanted]) {
    const [smallest, largest] = CLASS_SIZES[intervalClass];
    const candidates = pool.filter((note) => {
      const size = Math.abs(note - previous);
      return size >= smallest && size <= largest;
    });
    if (candidates.length > 0) return random.pick(candidates);
  }
  return nearest(pool, previous);
}

/** The pool note nearest to `target` (the lower one on a tie); `target` for an empty pool. */
export function nearest(pool: readonly number[], target: number): number {
  let best = target;
  let bestDistance = Infinity;
  for (const note of pool) {
    const distance = Math.abs(note - target);
    if (distance < bestDistance) {
      best = note;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * The candidates a step away from one of `targets` (so the melody walks into the next strong
 * note), or all candidates when none is or there are no targets.
 */
export function approaching(
  candidates: readonly number[],
  targets: readonly number[],
): readonly number[] {
  if (targets.length === 0) return candidates;
  const near = candidates.filter((c) =>
    targets.some((t) => Math.abs(t - c) >= 1 && Math.abs(t - c) <= STEP_MAX_SEMITONES)
  );
  return near.length > 0 ? near : candidates;
}
