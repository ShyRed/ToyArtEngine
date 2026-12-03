/**
 * Floating Origin helpers (M13 §6.1, WLD-07, ADR 0088): when a Recenter is due and where the origin
 * goes (a multiple of the tile in x and z, y 0), and conversions between World Positions (float64)
 * and render and physics space (`world − origin`).
 *
 * @module
 */

import { FLOATING_ORIGIN_TILE_M, type Vec3 } from "@toyart/core";

/** Default Recenter threshold, m. */
export const DEFAULT_RECENTER_THRESHOLD_M = 1000;

/** Options of the Floating Origin. */
export interface FloatingOriginOptions {
  /** m, default 1000; > 0 and ≥ tile / 2. */
  readonly threshold?: number;
  /** m, default `FLOATING_ORIGIN_TILE_M`; a positive multiple of 64. */
  readonly tile?: number;
}

/**
 * The problems of Floating Origin options ([] when valid): the threshold must be finite, > 0 and
 * ≥ tile / 2, the tile a positive multiple of 64. The engine reports them as TAE9024.
 */
export function floatingOriginProblems(options: FloatingOriginOptions = {}): string[] {
  const problems: string[] = [];
  const tile = options.tile ?? FLOATING_ORIGIN_TILE_M;
  const threshold = options.threshold ?? DEFAULT_RECENTER_THRESHOLD_M;
  if (!Number.isFinite(tile) || tile <= 0 || tile % 64 !== 0) {
    problems.push(`tile must be a positive multiple of 64 m, got ${tile}`);
  }
  if (!Number.isFinite(threshold) || threshold <= 0) {
    problems.push(`threshold must be a finite number > 0, got ${threshold}`);
  } else if (Number.isFinite(tile) && threshold < tile / 2) {
    problems.push(`threshold must be at least tile / 2 (${tile / 2} m), got ${threshold}`);
  }
  return problems;
}

/**
 * The new origin for a focus, or null when no Recenter is due. Pure. Returns
 * `{ x: round(focus.x / tile) · tile, y: 0, z: round(focus.z / tile) · tile }` when the focus is more
 * than `threshold` from the origin in x or z. Invalid options throw a RangeError listing
 * {@link floatingOriginProblems}.
 */
export function recenterTarget(
  origin: Readonly<Vec3>,
  focus: Readonly<Vec3>,
  options?: FloatingOriginOptions,
): Vec3 | null {
  const tile = options?.tile ?? FLOATING_ORIGIN_TILE_M;
  const threshold = options?.threshold ?? DEFAULT_RECENTER_THRESHOLD_M;
  if (options !== undefined && (options.tile !== undefined || options.threshold !== undefined)) {
    const problems = floatingOriginProblems(options);
    if (problems.length > 0) {
      throw new RangeError(`Invalid Floating Origin options: ${problems.join("; ")}`);
    }
  }
  if (!Number.isFinite(focus.x) || !Number.isFinite(focus.z)) return null;
  if (Math.abs(focus.x - origin.x) <= threshold && Math.abs(focus.z - origin.z) <= threshold) {
    return null;
  }
  return {
    x: Math.round(focus.x / tile) * tile + 0, // + 0 turns -0 into 0
    y: 0,
    z: Math.round(focus.z / tile) * tile + 0,
  };
}

/** out = world − origin (render and physics space); returns out. */
export function toLocalPosition(out: Vec3, world: Readonly<Vec3>, origin: Readonly<Vec3>): Vec3 {
  out.x = world.x - origin.x;
  out.y = world.y - origin.y;
  out.z = world.z - origin.z;
  return out;
}

/** out = local + origin (World Position); returns out. */
export function toWorldPosition(out: Vec3, local: Readonly<Vec3>, origin: Readonly<Vec3>): Vec3 {
  out.x = local.x + origin.x;
  out.y = local.y + origin.y;
  out.z = local.z + origin.z;
  return out;
}
