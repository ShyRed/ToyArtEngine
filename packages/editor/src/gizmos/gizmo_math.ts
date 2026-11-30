/**
 * Gizmo math (EDT-04, M08 §7): pure functions turning two screen rays (pointer down, pointer now)
 * into a drag along an axis, across a plane or around a ring, plus snapping and the 2.5D axis
 * lock. Exported for tests and extensions.
 *
 * @module
 */

import type { Perspective, Vec3 } from "@toyart/core";

/** A world-space ray; `direction` need not be normalised. */
export interface Ray {
  readonly origin: Vec3;
  readonly direction: Vec3;
}

/** A gizmo axis. */
export type Axis = "x" | "y" | "z";

/** The axes each tool may use. */
export type GizmoAxes = {
  readonly move: readonly Axis[];
  readonly rotate: readonly Axis[];
  readonly scale: readonly Axis[];
};

/** Below this a ray counts as parallel to an axis or plane. */
const PARALLEL_EPSILON = 1e-9;

/** `value` rounded to the nearest multiple of `step` (unchanged when step <= 0). */
export function snap(value: number, step: number): number {
  if (!(step > 0)) return value;
  const snapped = Math.round(value / step) * step;
  // Round off float noise (0.1 * 3 = 0.30000000000000004) and never return -0.
  return Number(snapped.toFixed(10)) + 0;
}

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const normalized = (a: Vec3): Vec3 => {
  const length = Math.hypot(a.x, a.y, a.z);
  return length === 0
    ? { x: 0, y: 0, z: 0 }
    : { x: a.x / length, y: a.y / length, z: a.z / length };
};

/** Parameter along the (unit) axis line of the point closest to `ray`; null when parallel. */
function axisParameter(ray: Ray, origin: Vec3, axis: Vec3): number | null {
  const d = ray.direction;
  const w = sub(origin, ray.origin);
  const b = dot(axis, d);
  const c = dot(d, d);
  const denominator = c - b * b;
  if (Math.abs(denominator) < PARALLEL_EPSILON * Math.max(1, c)) return null;
  return (b * dot(d, w) - c * dot(axis, w)) / denominator;
}

/** Signed distance along `axis` between where ray0 and ray1 cross the axis line through `origin`. */
export function axisDragDistance(ray0: Ray, ray1: Ray, origin: Vec3, axis: Vec3): number {
  const unit = normalized(axis);
  const t0 = axisParameter(ray0, origin, unit);
  const t1 = axisParameter(ray1, origin, unit);
  if (t0 === null || t1 === null) return 0;
  return t1 - t0;
}

/** Where `ray` meets the plane (point + normal), or null when parallel. */
export function rayPlaneHit(ray: Ray, point: Vec3, normal: Vec3): Vec3 | null {
  const denominator = dot(ray.direction, normal);
  if (Math.abs(denominator) < PARALLEL_EPSILON) return null;
  const t = dot(sub(point, ray.origin), normal) / denominator;
  return {
    x: ray.origin.x + ray.direction.x * t,
    y: ray.origin.y + ray.direction.y * t,
    z: ray.origin.z + ray.direction.z * t,
  };
}

/** Delta on a plane (point + normal) between two rays; null when a ray is parallel to it. */
export function planeDragDelta(ray0: Ray, ray1: Ray, point: Vec3, normal: Vec3): Vec3 | null {
  const a = rayPlaneHit(ray0, point, normal);
  const b = rayPlaneHit(ray1, point, normal);
  if (a === null || b === null) return null;
  return sub(b, a);
}

/** Angle (degrees, signed) swept around `axis` through `origin` between two rays. */
export function ringDragAngle(ray0: Ray, ray1: Ray, origin: Vec3, axis: Vec3): number {
  const unit = normalized(axis);
  const a = rayPlaneHit(ray0, origin, unit);
  const b = rayPlaneHit(ray1, origin, unit);
  if (a === null || b === null) return 0;
  const v0 = sub(a, origin);
  const v1 = sub(b, origin);
  if (dot(v0, v0) === 0 || dot(v1, v1) === 0) return 0;
  return Math.atan2(dot(unit, cross(v0, v1)), dot(v0, v1)) * 180 / Math.PI;
}

/** The axis lock of a Perspective (§7). */
export function gizmoAxesFor(perspective: Perspective): GizmoAxes {
  switch (perspective) {
    case "sideScroller":
      return { move: ["x", "y"], rotate: ["z"], scale: ["x", "y"] };
    case "topDown":
      return { move: ["x", "z"], rotate: ["y"], scale: ["x", "y", "z"] };
    default:
      return { move: ["x", "y", "z"], rotate: ["x", "y", "z"], scale: ["x", "y", "z"] };
  }
}

/** The unit vector of an axis. */
export function axisVector(axis: Axis): Vec3 {
  return { x: axis === "x" ? 1 : 0, y: axis === "y" ? 1 : 0, z: axis === "z" ? 1 : 0 };
}
