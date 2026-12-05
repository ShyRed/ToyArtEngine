/**
 * Pure, allocation-free zone math for Reverb and Ambience Zones (M14 contract §10, §11): the
 * weight of the listener in a box or sphere with a smoothstep falloff ramp inside the border, the
 * zone rotated by its `transform.rotation`; the active Reverb Zone by priority then weight; the
 * loudest Ambience Beds.
 *
 * The weight follows `@toyart/style`'s `zoneWeight` (depth inside the shape, `smoothstep(0,
 * falloff, depth)`, `falloff` 0 = hard edge) with two differences the audio Components need: the
 * box is rotated, and a sphere's `size.x` is its diameter (the Components' field docs).
 *
 * @module
 */

import type { Quat, Vec3 } from "@toyart/core";

/** The shape fields of a Reverb or Ambience Zone. */
export interface ZoneVolume {
  readonly shape: "box" | "sphere";
  /** Box size; a sphere uses `x` as its diameter. */
  readonly size: Readonly<Vec3>;
  /** Width of the weight ramp inside the border, m (0 = hard edge). */
  readonly falloff: number;
}

/**
 * Writes the meters `point` lies inside the zone at `center` into `out[index]` (negative
 * outside). `rotation` is the zone's world rotation (null = axis-aligned).
 */
export function writeZoneDepth(
  out: Float64Array,
  index: number,
  zone: ZoneVolume,
  center: Readonly<Vec3>,
  rotation: Readonly<Quat> | null,
  point: Readonly<Vec3>,
): void {
  let dx = point.x - center.x;
  let dy = point.y - center.y;
  let dz = point.z - center.z;
  if (zone.shape === "sphere") {
    out[index] = Math.max(zone.size.x, 0) / 2 - Math.sqrt(dx * dx + dy * dy + dz * dz);
    return;
  }
  if (rotation !== null && rotation.w !== 1) {
    // Rotate the offset by the inverse rotation: v' = v + w·t + q×t with t = 2·(q×v), q = −xyz.
    const qx = -rotation.x, qy = -rotation.y, qz = -rotation.z, qw = rotation.w;
    const tx = 2 * (qy * dz - qz * dy);
    const ty = 2 * (qz * dx - qx * dz);
    const tz = 2 * (qx * dy - qy * dx);
    const rx = dx + qw * tx + (qy * tz - qz * ty);
    const ry = dy + qw * ty + (qz * tx - qx * tz);
    const rz = dz + qw * tz + (qx * ty - qy * tx);
    dx = rx;
    dy = ry;
    dz = rz;
  }
  const x = Math.max(zone.size.x, 0) / 2 - Math.abs(dx);
  const y = Math.max(zone.size.y, 0) / 2 - Math.abs(dy);
  const z = Math.max(zone.size.z, 0) / 2 - Math.abs(dz);
  out[index] = Math.min(x, y, z);
}

/**
 * Writes the listener's weight in the zone (0..1, smoothstep over `falloff` inside the border)
 * into `out[index]`. Results go through a typed array, as in style's `measureZone`, so no
 * fractional double is boxed on the way back from a call.
 */
export function writeZoneWeight(
  out: Float64Array,
  index: number,
  zone: ZoneVolume,
  center: Readonly<Vec3>,
  rotation: Readonly<Quat> | null,
  point: Readonly<Vec3>,
): void {
  writeZoneDepth(out, index, zone, center, rotation, point);
  const depth = out[index];
  if (!(depth > 0)) {
    out[index] = 0;
  } else if (zone.falloff > 0) {
    const t = Math.min(depth / zone.falloff, 1);
    out[index] = t * t * (3 - 2 * t);
  } else {
    out[index] = 1;
  }
}

/** Meters `point` lies inside the zone (negative outside); convenience over {@link writeZoneDepth}. */
export function zoneDepthAt(
  zone: ZoneVolume,
  center: Readonly<Vec3>,
  rotation: Readonly<Quat> | null,
  point: Readonly<Vec3>,
): number {
  writeZoneDepth(scratch, 0, zone, center, rotation, point);
  return scratch[0];
}

/** The listener's weight in the zone, 0..1; convenience over {@link writeZoneWeight}. */
export function zoneWeightAt(
  zone: ZoneVolume,
  center: Readonly<Vec3>,
  rotation: Readonly<Quat> | null,
  point: Readonly<Vec3>,
): number {
  writeZoneWeight(scratch, 0, zone, center, rotation, point);
  return scratch[0];
}

const scratch = new Float64Array(1);

/**
 * Index of the active Reverb Zone among the first `count`: the highest priority among zones with
 * weight > 0, then the highest weight, then the lowest index. -1 when no zone has weight.
 */
export function pickActiveZone(
  priorities: ArrayLike<number>,
  weights: ArrayLike<number>,
  count: number,
): number {
  let best = -1;
  for (let i = 0; i < count; i++) {
    if (!(weights[i] > 0)) continue;
    if (
      best < 0 || priorities[i] > priorities[best] ||
      (priorities[i] === priorities[best] && weights[i] > weights[best])
    ) {
      best = i;
    }
  }
  return best;
}

/**
 * Writes into `out` the indices of the (at most `max`) highest weights > 0 among the first
 * `count` where `eligible[i]` is non-zero, loudest first (ties: lower index). Returns how many.
 */
export function selectLoudest(
  weights: ArrayLike<number>,
  eligible: ArrayLike<number>,
  count: number,
  max: number,
  out: Int32Array,
): number {
  let chosen = 0;
  const limit = Math.min(max, out.length);
  while (chosen < limit) {
    let best = -1;
    for (let i = 0; i < count; i++) {
      if (eligible[i] === 0 || !(weights[i] > 0) || contains(out, chosen, i)) continue;
      if (best < 0 || weights[i] > weights[best]) best = i;
    }
    if (best < 0) break;
    out[chosen++] = best;
  }
  return chosen;
}

function contains(values: Int32Array, length: number, value: number): boolean {
  for (let i = 0; i < length; i++) if (values[i] === value) return true;
  return false;
}
