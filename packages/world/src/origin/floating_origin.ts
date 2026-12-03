/**
 * Floating Origin helpers (M13 §6.1, WLD-07, ADR 0088): when a Recenter is due and where the origin
 * goes (a multiple of the tile in x and z, y 0), and conversions between World Positions (float64)
 * and render and physics space (`world − origin`).
 *
 * M13 seed: the public types; stream C implements the bodies.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";

/** Options of the Floating Origin. */
export interface FloatingOriginOptions {
  /** m, default 1000; > 0 and ≥ tile / 2. */
  readonly threshold?: number;
  /** m, default `FLOATING_ORIGIN_TILE_M`; a positive multiple of 64. */
  readonly tile?: number;
}

/**
 * The new origin for a focus, or null when no Recenter is due. Pure. Returns
 * `{ x: round(focus.x / tile) · tile, y: 0, z: round(focus.z / tile) · tile }` when the focus is more
 * than `threshold` from the origin in x or z.
 */
export function recenterTarget(
  origin: Readonly<Vec3>,
  focus: Readonly<Vec3>,
  options?: FloatingOriginOptions,
): Vec3 | null {
  void origin;
  void focus;
  void options;
  throw new Error("M13: not implemented");
}

/** out = world − origin (render and physics space); returns out. */
export function toLocalPosition(out: Vec3, world: Readonly<Vec3>, origin: Readonly<Vec3>): Vec3 {
  void out;
  void world;
  void origin;
  throw new Error("M13: not implemented");
}

/** out = local + origin (World Position); returns out. */
export function toWorldPosition(out: Vec3, local: Readonly<Vec3>, origin: Readonly<Vec3>): Vec3 {
  void out;
  void local;
  void origin;
  throw new Error("M13: not implemented");
}
