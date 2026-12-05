/**
 * Decibel helpers of the sound sources.
 *
 * @module
 */

/** Lowest level the sound sources write, dB (treated as silence). */
export const SILENCE_DB = -80;

/** Linear gain of `db` decibels. */
export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

/** `20·log10(weight)` clamped to {@link SILENCE_DB} (weight 0 → silence). */
export function weightToDb(weight: number): number {
  if (!(weight > 0)) return SILENCE_DB;
  return Math.max(SILENCE_DB, 20 * Math.log10(weight));
}
