/**
 * Impostor Variants (PERF-15; M23 contract §4.6): every derived placement of a Recipe with
 * `"impostor": true` draws with one of a few fixed seeds of that Recipe, so its Impostor species
 * bake a handful of atlases instead of one per placement. Cosmetic only: Gameplay Object proxies,
 * colliders and Critical Data never read the mapped seed.
 *
 * @module
 */

/** The default number of Impostor Variants of a Recipe (TUNED, M23 §4.6). */
export const IMPOSTOR_VARIANTS_DEFAULT = 6;

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/**
 * The Impostor Variant seed of a derived seed (M23 §4.6). Pure, deterministic, integer only.
 *
 * Maps `seed` onto one of `variants` fixed seeds of `recipe`: the FNV-1a hash of the Recipe ID
 * and `seed mod variants`, finished with an avalanche mix. Returns a non-negative int32. A
 * `variants` below 1 counts as 1; fractional inputs are truncated.
 *
 * @example
 * ```ts
 * impostorVariantSeed("oakTree", 1234, 6) === impostorVariantSeed("oakTree", 1240, 6); // true
 * ```
 */
export function impostorVariantSeed(recipe: string, seed: number, variants: number): number {
  const count = Math.max(1, Math.trunc(variants));
  const whole = Math.trunc(seed);
  const variant = ((whole % count) + count) % count;
  let hash = FNV_OFFSET;
  for (let index = 0; index < recipe.length; index++) {
    hash = Math.imul(hash ^ recipe.charCodeAt(index), FNV_PRIME);
  }
  for (let shift = 0; shift < 32; shift += 8) {
    hash = Math.imul(hash ^ ((variant >>> shift) & 0xff), FNV_PRIME);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return hash & 0x7fffffff;
}
