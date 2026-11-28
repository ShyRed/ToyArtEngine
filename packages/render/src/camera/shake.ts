/**
 * Screen shake and zoom punch (REN-06; M02 contract §8.3), pure and deterministic.
 *
 * The shake is smooth 1D value noise (one independent channel per offset axis and one for roll)
 * sampled at 18 lattice points per second; the lattice values come from an integer hash of the
 * seed, the channel and the lattice index, so the same seed and time always give the same shake,
 * with no `Math.random` and no allocation.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";

/** Largest shake offset per axis at full trauma (m). */
const SHAKE_OFFSET_METERS = 0.15;
/** Largest roll at full trauma (deg). */
const SHAKE_ROLL_DEG = 3;
/** Lattice points of the value noise per second. */
const SHAKE_FREQUENCY_HZ = 18;
/** FOV reduction at a full zoom punch (15 %). */
const ZOOM_PUNCH_FOV_REDUCTION = 0.15;

/**
 * Shake offset (m) and roll (deg) for trauma at time t: amplitude trauma² × 0.15 m, roll
 * trauma² × 3°, 18 Hz value noise seeded by `seed`.
 *
 * `trauma` is clamped to 0..1. `offset` is in camera-local axes (x right, y up, z backward along
 * the view); render rotates it into the World with the camera yaw.
 */
export function traumaShake(
  out: { offset: Vec3; rollDeg: number },
  trauma: number,
  t: number,
  seed: number,
): void {
  const amount = trauma > 0 ? (trauma < 1 ? trauma : 1) : 0; // also maps NaN to 0
  const strength = amount * amount;
  if (strength === 0) {
    out.offset.x = 0;
    out.offset.y = 0;
    out.offset.z = 0;
    out.rollDeg = 0;
    return;
  }
  const u = (Number.isFinite(t) ? t : 0) * SHAKE_FREQUENCY_HZ;
  out.offset.x = valueNoise(seed, 0, u) * strength * SHAKE_OFFSET_METERS;
  out.offset.y = valueNoise(seed, 1, u) * strength * SHAKE_OFFSET_METERS;
  out.offset.z = valueNoise(seed, 2, u) * strength * SHAKE_OFFSET_METERS;
  out.rollDeg = valueNoise(seed, 3, u) * strength * SHAKE_ROLL_DEG;
}

/** FOV multiplier for a zoom punch: 1 − 0.15 × punch² (punch clamped to 0..1), so a full punch narrows the FOV by 15 %. */
export function zoomPunchFovScale(punch: number): number {
  const amount = punch > 0 ? (punch < 1 ? punch : 1) : 0; // also maps NaN to 0
  return 1 - ZOOM_PUNCH_FOV_REDUCTION * amount * amount;
}

/** Smooth value noise in [-1, 1] at lattice coordinate `u` for one seed and channel. */
function valueNoise(seed: number, channel: number, u: number): number {
  const cell = Math.floor(u);
  const fraction = u - cell;
  const index = cell | 0;
  const a = latticeValue(seed, channel, index);
  const b = latticeValue(seed, channel, (index + 1) | 0);
  const smooth = fraction * fraction * (3 - 2 * fraction);
  return a + (b - a) * smooth;
}

/** A hashed lattice value in [-1, 1] (MurmurHash3 finalizer over seed, channel and index). */
function latticeValue(seed: number, channel: number, index: number): number {
  let h = Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(channel + 1, 0x85ebca6b) ^
    Math.imul(index, 0xc2b2ae35);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) / 0xffffffff) * 2 - 1;
}
