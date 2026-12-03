/**
 * Terrain under the pointer and the brush circle (EDT-10, M13 contract §16.1): a screen ray
 * marched against the seam's edited terrain height, and the circle's outline sampled on the
 * terrain. Pure: heights come from a `heightAt` function (the seam's).
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { Ray } from "../gizmos/gizmo_math.ts";

/** Terrain height at a World Position (x, z), or null without terrain there. */
export type HeightAt = (x: number, z: number) => number | null;

/** TUNED: ray march step, m (terrain samples are 1 m apart). */
export const TERRAIN_PICK_STEP_M = 0.5;

/** TUNED: how far the ray is followed, m. */
export const TERRAIN_PICK_MAX_DISTANCE_M = 1500;

/** Bisection steps after the march crossed the surface (0.5 m / 2^12 is well below a millimetre). */
const REFINE_STEPS = 12;

/** Height of the ray above the terrain at distance t, or null without terrain there. */
function clearance(ray: Ray, heightAt: HeightAt, t: number): number | null {
  const x = ray.origin.x + ray.direction.x * t;
  const z = ray.origin.z + ray.direction.z * t;
  const height = heightAt(x, z);
  return height === null ? null : ray.origin.y + ray.direction.y * t - height;
}

/** The point of the ray at distance t, on the terrain's height. */
function pointAt(ray: Ray, heightAt: HeightAt, t: number): Vec3 {
  const x = ray.origin.x + ray.direction.x * t;
  const z = ray.origin.z + ray.direction.z * t;
  return { x, y: heightAt(x, z) ?? ray.origin.y + ray.direction.y * t, z };
}

/**
 * The first point where `ray` (direction of any length) meets the terrain, or null when it misses
 * within {@link TERRAIN_PICK_MAX_DISTANCE_M} (or there is no terrain along it). Stretches without
 * terrain are skipped.
 */
export function terrainUnderRay(
  ray: Ray,
  heightAt: HeightAt,
  maxDistance: number = TERRAIN_PICK_MAX_DISTANCE_M,
): Vec3 | null {
  const length = Math.hypot(ray.direction.x, ray.direction.y, ray.direction.z);
  if (!(length > 0)) return null;
  const unit: Ray = {
    origin: ray.origin,
    direction: {
      x: ray.direction.x / length,
      y: ray.direction.y / length,
      z: ray.direction.z / length,
    },
  };
  let previous: number | null = null;
  for (let t = 0; t <= maxDistance; t += TERRAIN_PICK_STEP_M) {
    const above = clearance(unit, heightAt, t);
    if (above === null) {
      previous = null;
      continue;
    }
    if (above <= 0) {
      if (previous === null) return pointAt(unit, heightAt, t); // starts below or at a terrain edge
      return pointAt(unit, heightAt, refine(unit, heightAt, previous, t));
    }
    previous = t;
  }
  return null;
}

/** Bisects between a distance above the terrain and one below it. */
function refine(ray: Ray, heightAt: HeightAt, above: number, below: number): number {
  let low = above;
  let high = below;
  for (let step = 0; step < REFINE_STEPS; step++) {
    const middle = (low + high) / 2;
    const clear = clearance(ray, heightAt, middle);
    if (clear !== null && clear > 0) low = middle;
    else high = middle;
  }
  return high;
}

/** TUNED: points of the brush circle's outline. */
export const BRUSH_CIRCLE_SEGMENTS = 48;

/**
 * The brush circle's outline on the terrain: `segments` points at `radius` around `center`, each
 * at the terrain's height (the centre's height where there is no terrain).
 */
export function brushCircle(
  center: Readonly<Vec3>,
  radius: number,
  heightAt: HeightAt,
  segments: number = BRUSH_CIRCLE_SEGMENTS,
): Vec3[] {
  const points: Vec3[] = [];
  for (let index = 0; index < segments; index++) {
    const angle = (index / segments) * Math.PI * 2;
    const x = center.x + Math.cos(angle) * radius;
    const z = center.z + Math.sin(angle) * radius;
    points.push({ x, y: heightAt(x, z) ?? center.y, z });
  }
  return points;
}
