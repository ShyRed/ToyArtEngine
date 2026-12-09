/**
 * Authoring helpers of the Toy Figure clip set (M21 contract §15.3): a clip is written as a
 * function of its phase (0–1) per bone, in degrees about the bone's local X, Y and Z axes, and
 * sampled into quaternion key tracks once when the clip module loads. Pure.
 *
 * Angle conventions on the Toy Rig (characters face +Z, `-l` limbs at +X, rest rotations identity):
 * X > 0 swings a hanging limb backwards and leans the spine and head forwards; Z > 0 lifts the left
 * arm sideways (the right arm lifts with Z < 0); Y turns about the vertical.
 *
 * @module
 */

import type { ToyClipData, ToyClipTrack } from "./toy_figure_clips.ts";

/** Euler angles in degrees (applied X, then Y, then Z). */
export type Degrees = readonly [number, number, number];

/** A bone's pose over the clip phase p (0–1). */
export type BoneCurve = (p: number) => Degrees;

/** How one clip is authored. */
export interface ClipAuthoring {
  readonly durationS: number;
  readonly loop: boolean;
  /** Keys per track (the first and last coincide for loops). */
  readonly keys: number;
  readonly bones: Readonly<Record<string, BoneCurve>>;
  /** Hips height as a ratio of the figure's hips height, over the phase. */
  readonly hips?: (p: number) => number;
}

/** Bones every clip writes, so a blend never falls back to a stale pose (rest when not authored). */
export const ANIMATED_BONES: readonly string[] = Object.freeze([
  "hips",
  "spine",
  "chest",
  "neck",
  "head",
  "upperArm-l",
  "hand-l",
  "upperArm-r",
  "hand-r",
  "upperLeg-l",
  "foot-l",
  "upperLeg-r",
  "foot-r",
]);

const REST: BoneCurve = () => [0, 0, 0];

/** Samples an authored clip into its data. */
export function authorClip(clip: ClipAuthoring): ToyClipData {
  const times: number[] = [];
  for (let k = 0; k < clip.keys; k++) {
    times.push(round((k / (clip.keys - 1)) * clip.durationS));
  }
  const rotations: Record<string, ToyClipTrack> = {};
  for (const bone of ANIMATED_BONES) {
    const curve = clip.bones[bone] ?? REST;
    const values: number[] = [];
    for (let k = 0; k < clip.keys; k++) {
      const [x, y, z] = curve(k / (clip.keys - 1));
      values.push(...quaternionFromDegrees(x, y, z));
    }
    rotations[bone] = Object.freeze({
      times: Object.freeze([...times]),
      values: Object.freeze(values),
    });
  }
  const hips = clip.hips ?? (() => 1);
  const hipsValues = times.map((_, k) => round(hips(k / (clip.keys - 1))));
  return Object.freeze({
    durationS: clip.durationS,
    loop: clip.loop,
    rotations: Object.freeze(rotations),
    hipsHeight: Object.freeze({
      times: Object.freeze([...times]),
      values: Object.freeze(hipsValues),
    }),
  });
}

/** The quaternion (x, y, z, w) of Euler angles in degrees, applied X then Y then Z. */
export function quaternionFromDegrees(
  x: number,
  y: number,
  z: number,
): [number, number, number, number] {
  const toRad = Math.PI / 360; // half angles
  const cx = Math.cos(x * toRad), sx = Math.sin(x * toRad);
  const cy = Math.cos(y * toRad), sy = Math.sin(y * toRad);
  const cz = Math.cos(z * toRad), sz = Math.sin(z * toRad);
  // q = qz · qy · qx (X applied first).
  return [
    round(sx * cy * cz - cx * sy * sz),
    round(cx * sy * cz + sx * cy * sz),
    round(cx * cy * sz - sx * sy * cz),
    round(cx * cy * cz + sx * sy * sz),
  ];
}

/** sin of the full cycle at phase p, shifted by `offset` cycles. */
export function wave(p: number, offset = 0): number {
  return Math.sin((p + offset) * Math.PI * 2);
}

/** 0 → 1 → 0 over the phase (a hump; `power` sharpens it). */
export function hump(p: number, power = 1): number {
  return Math.pow(Math.sin(Math.min(1, Math.max(0, p)) * Math.PI), power);
}

/** Smooth 0 → 1 between `a` and `b`. */
export function ramp(p: number, a: number, b: number): number {
  const t = Math.min(1, Math.max(0, (p - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function round(value: number): number {
  return Math.round(value * 1e5) / 1e5;
}
