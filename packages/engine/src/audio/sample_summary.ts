/**
 * The summary automation reports for a rendered SFX variant (M14 contract §16.4, §19.1): the
 * FNV-1a hash over the Float32 bits (`hashSamples`, the same hash the Deno-side fixture uses),
 * the length in samples and the peak |sample|. Lazy (imports `@toyart/procgen/sfx`).
 *
 * @module
 */

import { hashSamples } from "@toyart/procgen/sfx";

/** `{ hash, length, peak }` of `samples`. */
export function summarizeSamples(
  samples: Float32Array,
): { hash: string; length: number; peak: number } {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  return { hash: hashSamples(samples), length: samples.length, peak };
}
