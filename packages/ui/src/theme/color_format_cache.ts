/**
 * Allocation-free colour formatting for the theme writer (M05 contract §6.2): an OKLab colour is
 * reduced to its exact 8-bit sRGB triple (the same clamping and rounding as `oklabToHex`), packed
 * into one integer key, and a small per-variable cache maps that key to its `#RRGGBB` string, so a
 * steady or oscillating value never formats (allocates) again and a cached string is always exactly
 * what `oklabToHex` would return.
 *
 * @module
 */

import { linearToSrgb, oklabToHex, oklabToLinearSrgb } from "@toyart/style";

/** Entries kept per variable before the cache starts over (TUNED, §6.2). */
export const COLOR_CACHE_SIZE = 64;

/** One sRGB channel byte of a linear value (clamped, as `oklabToHex` does). */
function channelByte(value: number): number {
  const encoded = linearToSrgb(Math.min(1, Math.max(0, value)));
  return Math.round(Math.min(1, Math.max(0, encoded)) * 255);
}

/**
 * The `0xRRGGBB` integer `oklabToHex(lightness, a, b)` stands for; `linear` (three floats) is the
 * caller's scratch (no allocation, no module state).
 */
export function oklabHexKey(lightness: number, a: number, b: number, linear: Float64Array): number {
  oklabToLinearSrgb(lightness, a, b, linear);
  return channelByte(linear[0]) * 65536 + channelByte(linear[1]) * 256 + channelByte(linear[2]);
}

/** The formatted `#RRGGBB` strings of one variable, by {@link oklabHexKey}. */
export class HexCache {
  readonly #byKey = new Map<number, string>();

  /** The string of `key`, formatting (L, a, b) on a miss. */
  format(key: number, lightness: number, a: number, b: number): string {
    const cached = this.#byKey.get(key);
    if (cached !== undefined) return cached;
    const text = oklabToHex(lightness, a, b);
    if (this.#byKey.size >= COLOR_CACHE_SIZE) this.#byKey.clear();
    this.#byKey.set(key, text);
    return text;
  }
}
