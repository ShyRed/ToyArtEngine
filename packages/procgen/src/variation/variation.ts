/**
 * Variation helpers (PROC-15; M11 contract §5): seeded jitter of scale, yaw, tint, pitch and gain,
 * and the one-call per-instance variation that scatter and Recipe placement use.
 *
 * @module
 */

import { type Seed, SeededRandom } from "@toyart/core";
import { procgenErrors } from "../procgen_errors.ts";
import type { VariationOptions } from "../recipes/recipe_document.ts";

export type { VariationOptions } from "../recipes/recipe_document.ts";

/** A per-instance tint offset in OKLab terms, applied by render on top of the Palette Slot color. */
export interface InstanceTint {
  /** Lightness offset (OKLab L). */
  readonly dL: number;
  /** Hue offset in degrees. */
  readonly dHue: number;
}

/** One instance's variation: yaw (radians), uniform scale factor and tint. */
export interface InstanceVariation {
  readonly yaw: number;
  readonly scale: number;
  readonly tint: InstanceTint;
}

/** The defaults of {@link VariationOptions}. */
export const VARIATION_DEFAULTS: Required<VariationOptions> = Object.freeze({
  yawDegrees: 180,
  scale: 0.15,
  lightness: 0.04,
  hueDegrees: 4,
});

const DEGREES_TO_RADIANS = Math.PI / 180;

/** A uniform value in [−amount, amount) from `random`. */
function symmetric(random: SeededRandom, amount: number): number {
  return random.range(-amount, amount);
}

/** `base × (1 + uniform(−amount, amount))`. */
export function jitterScale(random: SeededRandom, base: number, amount: number): number {
  return base * (1 + symmetric(random, amount));
}

/** A uniform yaw in radians within ±maxDegrees (default 180). */
export function jitterYaw(random: SeededRandom, maxDegrees = 180): number {
  return symmetric(random, maxDegrees) * DEGREES_TO_RADIANS;
}

/** A tint offset: dL in ±lightness, dHue in ±hueDegrees (default 4). */
export function jitterTint(random: SeededRandom, lightness: number, hueDegrees = 4): InstanceTint {
  const dL = symmetric(random, lightness);
  const dHue = symmetric(random, hueDegrees);
  return { dL, dHue };
}

/** A seeded weighted pick (equal weights when omitted). An empty list fails with TAE7902. */
export function pickVariant<T>(seed: Seed, variants: readonly T[], weights?: readonly number[]): T {
  if (variants.length === 0) {
    throw procgenErrors.invalidGenerator({
      name: "pickVariant",
      reason: "the variant list is empty",
    });
  }
  if (weights !== undefined && weights.length !== variants.length) {
    throw procgenErrors.invalidGenerator({
      name: "pickVariant",
      reason: `${weights.length} weights for ${variants.length} variants`,
    });
  }
  const random = new SeededRandom(seed);
  if (weights === undefined) return random.pick(variants);
  return variants[random.weightedIndex(weights)];
}

/** A playback-rate factor `2^(uniform(±semitones) / 12)` (ambient sound, particles). */
export function jitterPitch(random: SeededRandom, semitones: number): number {
  return 2 ** (symmetric(random, semitones) / 12);
}

/** A linear gain factor of `uniform(±decibels)` dB: `10^(dB / 20)`. */
export function jitterGain(random: SeededRandom, decibels: number): number {
  return 10 ** (symmetric(random, decibels) / 20);
}

/**
 * One instance's variation from its Seed: yaw within ±yawDegrees, scale `1 × (1 ± scale)`, tint
 * within ±lightness and ±hueDegrees, drawn in that order from `new SeededRandom(seed)`.
 */
export function instanceVariation(seed: Seed, options: VariationOptions = {}): InstanceVariation {
  const random = new SeededRandom(seed);
  const yaw = jitterYaw(random, options.yawDegrees ?? VARIATION_DEFAULTS.yawDegrees);
  const scale = jitterScale(random, 1, options.scale ?? VARIATION_DEFAULTS.scale);
  const tint = jitterTint(
    random,
    options.lightness ?? VARIATION_DEFAULTS.lightness,
    options.hueDegrees ?? VARIATION_DEFAULTS.hueDegrees,
  );
  return { yaw, scale, tint };
}
