/**
 * Paper Cutout motion curves (ANI-10, M03 contract §10.3): idle wobble about the bottom edge plus
 * the pop-in, pop-out, flip, fold and flutter actions. Pure functions of the profile's `cutout`
 * section and the time since the action started (`tau`, s).
 *
 * Pitch tips the cutout about its bottom edge (pivot `base`, local X axis); yaw turns it about its
 * vertical axis. Wobble and flutter are amplitudes (scaled by `motionScale`, like idle motion);
 * pop, flip and fold are fixed geometric angles.
 *
 * @module
 */

import { ease } from "@toyart/core";
import type { CutoutFeel } from "@toyart/style";
import { unitProgress } from "./feel_amounts.ts";

/** A cutout action stored in `cutoutMotion.action`. */
export type CutoutActionState = "none" | "popIn" | "popOut" | "flip" | "fold" | "flutter";

/** Pitch of a popped-out (lying) cutout, deg. */
export const POPPED_PITCH_DEG = -90;
/** Yaw of a flipped cutout, deg. */
export const FLIPPED_YAW_DEG = 180;
/** Pitch of a folded cutout, deg. */
export const FOLDED_PITCH_DEG = 90;

/** Action progress (shared clamp, see `unitProgress`). */
const progress = unitProgress;

/** Idle wobble pitch: `wobbleDeg · motionScale · sin(2π t / wobblePeriodS + 2π · phase)`. */
export function wobblePitchDeg(
  cutout: Readonly<CutoutFeel>,
  motionScale: number,
  t: number,
  phase: number,
): number {
  if (!(cutout.wobblePeriodS > 0)) return 0;
  return cutout.wobbleDeg * motionScale *
    Math.sin(2 * Math.PI * (t / cutout.wobblePeriodS + phase));
}

/** Pop-in pitch: −90° → 0 over `popS` (easeOutBack). */
export function popInPitchDeg(cutout: Readonly<CutoutFeel>, tau: number): number {
  return POPPED_PITCH_DEG * (1 - ease("easeOutBack", progress(tau, cutout.popS)));
}

/** Pop-out pitch: 0 → −90° over `popS` (easeInBack), then held. */
export function popOutPitchDeg(cutout: Readonly<CutoutFeel>, tau: number): number {
  return POPPED_PITCH_DEG * ease("easeInBack", progress(tau, cutout.popS));
}

/** Flip yaw: 0 → 180° over `flipS` (easeInOutSine), then held. */
export function flipYawDeg(cutout: Readonly<CutoutFeel>, tau: number): number {
  return FLIPPED_YAW_DEG * ease("easeInOutSine", progress(tau, cutout.flipS));
}

/** Fold pitch: 0 → 90° over `foldS` (easeInBack); stays folded. */
export function foldPitchDeg(cutout: Readonly<CutoutFeel>, tau: number): number {
  return FOLDED_PITCH_DEG * ease("easeInBack", progress(tau, cutout.foldS));
}

/** Flutter pitch while the action is `flutter`: `flutterDeg · motionScale · sin(2π · flutterHz · tau)`. */
export function flutterPitchDeg(
  cutout: Readonly<CutoutFeel>,
  motionScale: number,
  tau: number,
): number {
  return cutout.flutterDeg * motionScale * Math.sin(2 * Math.PI * cutout.flutterHz * tau);
}
