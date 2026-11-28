/**
 * Pure Style Zone weight math (STY-07, M03 contract §4.5).
 *
 * Depth inside a zone: box `min over axes of (size/2 - |p - c|)`, sphere `size.x - |p - c|`
 * (negative size components count as 0; negative depth = outside). Weight
 * `= zone.weight * smoothstep(0, falloff, depth)`; `falloff = 0` is a hard edge (1 inside, 0 at the
 * border and outside).
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";

/** The zone fields the weight needs (a `styleZone` Component is one). */
export interface ZoneShape {
  readonly shape: "box" | "sphere";
  readonly size: Readonly<Vec3>;
  readonly falloff: number;
  readonly weight: number;
}

/** Meters of `point` inside the zone centered at `center` (negative outside). */
export function zoneDepth(zone: ZoneShape, center: Readonly<Vec3>, point: Readonly<Vec3>): number {
  const sample = new Float64Array(ZONE_SAMPLE_SIZE);
  measureZone(sample, zone, center, point);
  return sample[ZONE_DEPTH];
}

/** The Style Layer weight of a zone for an anchor at `point` (0..zone.weight). */
export function zoneWeight(zone: ZoneShape, center: Readonly<Vec3>, point: Readonly<Vec3>): number {
  const sample = new Float64Array(ZONE_SAMPLE_SIZE);
  measureZone(sample, zone, center, point);
  return sample[ZONE_WEIGHT];
}

/** Index of the weight in a zone sample. */
export const ZONE_WEIGHT = 0;
/** Index of the depth (m) in a zone sample. */
export const ZONE_DEPTH = 1;
/** Floats per zone sample. */
export const ZONE_SAMPLE_SIZE = 2;

/**
 * Writes the weight and depth of `point` in the zone at `center` into `out` (allocation-free: a
 * typed array, so no double is boxed per Tick).
 */
export function measureZone(
  out: Float64Array,
  zone: ZoneShape,
  center: Readonly<Vec3>,
  point: Readonly<Vec3>,
): void {
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  const dz = point.z - center.z;
  let depth: number;
  if (zone.shape === "sphere") {
    depth = Math.max(zone.size.x, 0) - Math.sqrt(dx * dx + dy * dy + dz * dz);
  } else {
    const x = Math.max(zone.size.x, 0) / 2 - Math.abs(dx);
    const y = Math.max(zone.size.y, 0) / 2 - Math.abs(dy);
    const z = Math.max(zone.size.z, 0) / 2 - Math.abs(dz);
    depth = Math.min(x, y, z);
  }
  out[ZONE_DEPTH] = depth;
  if (!(depth > 0)) {
    out[ZONE_WEIGHT] = 0;
  } else if (!(zone.falloff > 0)) {
    out[ZONE_WEIGHT] = zone.weight;
  } else {
    const t = Math.min(depth / zone.falloff, 1);
    out[ZONE_WEIGHT] = zone.weight * t * t * (3 - 2 * t);
  }
}
