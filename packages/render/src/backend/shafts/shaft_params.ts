/**
 * The `shafts` section of the Frame's Style Vector (M21 contract §4.1, §6.2, §6.3), read for the
 * god-ray stage, the Shaft Cards and their motes. Pure and allocation-free.
 *
 * Reduced motion: the built-in "reduceMotion" Style Layer sets `animation.motionScale` to 0.5, so
 * a resolved `motionScale ≤ 0.5` stills the motes (`moteVelocityScale` 0); they stay visible.
 *
 * @module
 */

import {
  channelOffsets,
  createLinearRgb,
  type LinearRgb,
  readLinearRgb,
} from "../../post/style_vector_reads.ts";

/** `animation.motionScale` at or below which motes stand still (the "reduceMotion" layer's value). */
export const REDUCED_MOTION_SCALE = 0.5;

/** The shaft inputs of one Frame. */
export interface ShaftParams {
  /** `shafts.strength`, 0–2 (0 = no shafts). */
  strength: number;
  /** Linear `shafts.color`. */
  readonly color: LinearRgb;
  /** `shafts.decay`, 0.90–0.99. */
  decay: number;
  /** `shafts.length`, 0.1–1. */
  length: number;
  /** `shafts.motes`, 0–1. */
  motes: number;
  /** 1, or 0 under reduced motion (see the module doc). */
  moteVelocityScale: number;
}

const OFFSETS = channelOffsets({
  strength: "shafts.strength",
  color: "shafts.color",
  decay: "shafts.decay",
  length: "shafts.length",
  motes: "shafts.motes",
  motionScale: "animation.motionScale",
});

/** Fresh parameters (setup only): no shafts. */
export function createShaftParams(): ShaftParams {
  return {
    strength: 0,
    color: createLinearRgb(1, 1, 1),
    decay: 0.95,
    length: 0.5,
    motes: 0,
    moteVelocityScale: 1,
  };
}

/** Fills `out` from the Frame's Style Vector. */
export function shaftParamsFromVector(
  vector: Readonly<Float64Array>,
  out: ShaftParams,
): ShaftParams {
  out.strength = clamp(vector[OFFSETS.strength], 0, 2);
  readLinearRgb(vector, OFFSETS.color, out.color);
  out.decay = clamp(vector[OFFSETS.decay], 0.9, 0.99);
  out.length = clamp(vector[OFFSETS.length], 0.1, 1);
  out.motes = clamp(vector[OFFSETS.motes], 0, 1);
  out.moteVelocityScale = vector[OFFSETS.motionScale] <= REDUCED_MOTION_SCALE ? 0 : 1;
  return out;
}

function clamp(value: number, min: number, max: number): number {
  return value <= min ? min : value >= max ? max : value;
}
