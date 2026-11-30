/**
 * Collider size handles (EDT-17, M08 §15.2): where the handles of a box, sphere or capsule
 * collider sit in the world, and the collider a handle drag produces.
 *
 * A box face handle moves only its face: the size grows by the drag and `offset.position` moves by
 * half of it, so the opposite face stays put. Sphere and capsule handles change the radius (and the
 * capsule's top handle its total height) symmetrically. Pure math; the gizmo renders and drags.
 *
 * @module
 */

import type { Quat, Vec3 } from "@toyart/core";

/** Smallest size, radius or height a drag can produce (m, TUNED). */
export const MIN_COLLIDER_SIZE_M = 0.01;

/** The collider shapes that have size handles. */
export type SizedShape =
  | { readonly kind: "box"; readonly size: Vec3 }
  | { readonly kind: "sphere"; readonly radius: number }
  | { readonly kind: "capsule"; readonly height: number; readonly radius: number };

/** One handle: an id for the DOM, its world position and the world direction it drags along. */
export interface ColliderHandle {
  /** "box+x", "box-y", "radius", "height". */
  readonly id: string;
  readonly position: Vec3;
  readonly direction: Vec3;
}

/** What places the collider in the world. */
export interface ColliderPose {
  readonly position: Vec3;
  readonly rotation: Quat;
  readonly scale: Vec3;
  /** collider.offset.position (local, m). */
  readonly offset: Vec3;
}

/** True for the shapes that have size handles. */
export function isSizedShape(shape: { readonly kind: string }): shape is SizedShape {
  return shape.kind === "box" || shape.kind === "sphere" || shape.kind === "capsule";
}

/** `v` rotated by the unit quaternion `q`. */
export function rotate(q: Quat, v: Vec3): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

const AXES = ["x", "y", "z"] as const;
type AxisName = typeof AXES[number];

/** The world point of a local point of the collider. */
function toWorld(pose: ColliderPose, local: Vec3): Vec3 {
  const scaled = {
    x: (local.x + pose.offset.x) * pose.scale.x,
    y: (local.y + pose.offset.y) * pose.scale.y,
    z: (local.z + pose.offset.z) * pose.scale.z,
  };
  const turned = rotate(pose.rotation, scaled);
  return {
    x: pose.position.x + turned.x,
    y: pose.position.y + turned.y,
    z: pose.position.z + turned.z,
  };
}

/** A unit local axis. */
function unit(axis: AxisName, sign: number): Vec3 {
  return { x: axis === "x" ? sign : 0, y: axis === "y" ? sign : 0, z: axis === "z" ? sign : 0 };
}

/** The handles of a sized collider shape. */
export function colliderHandles(shape: SizedShape, pose: ColliderPose): readonly ColliderHandle[] {
  const handle = (id: string, local: Vec3, axis: AxisName, sign: number): ColliderHandle => ({
    id,
    position: toWorld(pose, local),
    direction: rotate(pose.rotation, unit(axis, sign)),
  });
  if (shape.kind === "box") {
    return AXES.flatMap((axis) =>
      [1, -1].map((sign) => {
        const local = unit(axis, (sign * shape.size[axis]) / 2);
        return handle(`box${sign > 0 ? "+" : "-"}${axis}`, local, axis, sign);
      })
    );
  }
  if (shape.kind === "sphere") return [handle("radius", unit("x", shape.radius), "x", 1)];
  return [
    handle("radius", unit("x", shape.radius), "x", 1),
    handle("height", unit("y", shape.height / 2), "y", 1),
  ];
}

/** The resized shape and offset after dragging `handleId` by `distance` metres (world, along the handle). */
export function resizeCollider(
  shape: SizedShape,
  offset: Vec3,
  scale: Vec3,
  handleId: string,
  distance: number,
): { readonly shape: SizedShape; readonly offset: Vec3 } {
  const clamp = (value: number) => Math.max(MIN_COLLIDER_SIZE_M, value);
  if (shape.kind === "box" && handleId.startsWith("box")) {
    const sign = handleId[3] === "+" ? 1 : -1;
    const axis = handleId[4] as AxisName;
    const local = distance / (scale[axis] || 1);
    const size = clamp(shape.size[axis] + local);
    const grown = size - shape.size[axis];
    return {
      shape: { kind: "box", size: { ...shape.size, [axis]: size } },
      offset: { ...offset, [axis]: offset[axis] + (sign * grown) / 2 },
    };
  }
  if (shape.kind === "sphere" && handleId === "radius") {
    return {
      shape: { kind: "sphere", radius: clamp(shape.radius + distance / (scale.x || 1)) },
      offset,
    };
  }
  if (shape.kind === "capsule" && handleId === "radius") {
    return { shape: { ...shape, radius: clamp(shape.radius + distance / (scale.x || 1)) }, offset };
  }
  if (shape.kind === "capsule" && handleId === "height") {
    const height = clamp(shape.height + (2 * distance) / (scale.y || 1));
    return { shape: { ...shape, height: Math.max(height, 2 * shape.radius) }, offset };
  }
  return { shape, offset };
}

/**
 * Where along the line `origin + t * direction` (unit direction) the ray comes closest: t in
 * metres. Null when the ray is parallel to the line.
 */
export function closestAlongLine(
  origin: Vec3,
  direction: Vec3,
  rayOrigin: Vec3,
  rayDirection: Vec3,
): number | null {
  const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
  const w = { x: origin.x - rayOrigin.x, y: origin.y - rayOrigin.y, z: origin.z - rayOrigin.z };
  const b = dot(direction, rayDirection);
  const c = dot(rayDirection, rayDirection);
  const a = dot(direction, direction);
  const denominator = a * c - b * b;
  if (Math.abs(denominator) < 1e-9) return null;
  const d = dot(direction, w);
  const e = dot(rayDirection, w);
  return (b * e - c * d) / denominator;
}
