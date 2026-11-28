/**
 * Queries of the fake backend (M02 contract §16.2): rays, shape casts and overlaps against the
 * AABB boxes of a {@link FakeScene} (the ground plane has no Entity and is not hit). Shapes are
 * reduced to their AABB, so a shape cast is a ray against boxes grown by the shape's half extents.
 * Allocation-free.
 *
 * @module
 */

import type { EntityId, Vec3 } from "@toyart/core";
import type { BackendHit } from "../backend/physics_backend.ts";
import type { QueryShape } from "../physics_world.ts";
import type { FakeBox, FakeScene } from "./fake_backend.ts";

const half: Vec3 = { x: 0, y: 0, z: 0 };
const ZERO: Readonly<Vec3> = Object.freeze({ x: 0, y: 0, z: 0 });
const ascending = (a: EntityId, b: EntityId): number => a - b;

function eligible(
  box: FakeBox,
  mask: number,
  exclude: EntityId | null,
  includeSensors: boolean,
): boolean {
  if (box.entity === exclude) return false;
  if (box.sensor && !includeSensors) return false;
  return (mask & (1 << (box.layer ?? 0))) !== 0;
}

/** Half extents of a query shape's AABB (rotation ignored), into the module scratch. */
function shapeHalf(shape: QueryShape): Readonly<Vec3> {
  switch (shape.kind) {
    case "sphere":
      half.x = half.y = half.z = shape.radius;
      break;
    case "box":
      half.x = shape.size.x / 2;
      half.y = shape.size.y / 2;
      half.z = shape.size.z / 2;
      break;
    case "capsule":
      half.x = half.z = shape.radius;
      half.y = shape.height / 2;
      break;
  }
  return half;
}

/** Closest box hit by a ray from `origin` along unit `direction`, boxes grown by `grow`. */
function castBoxes(
  scene: FakeScene,
  grow: Readonly<Vec3>,
  origin: Readonly<Vec3>,
  direction: Readonly<Vec3>,
  maxDistance: number,
  mask: number,
  exclude: EntityId | null,
  includeSensors: boolean,
  out: BackendHit,
): boolean {
  let best = Number.POSITIVE_INFINITY;
  let bestAxis = -1;
  let bestSign = 0;
  for (let i = 0; i < scene.boxCount; i++) {
    const box = scene.boxes[i]!;
    if (!eligible(box, mask, exclude, includeSensors)) continue;
    let enter = 0;
    let exit = maxDistance;
    let axis = -1;
    let sign = 0;
    let miss = false;
    for (let a = 0; a < 3 && !miss; a++) {
      const key = a === 0 ? "x" : a === 1 ? "y" : "z";
      const o = origin[key];
      const d = direction[key];
      const lo = box.min[key] - grow[key];
      const hi = box.max[key] + grow[key];
      if (Math.abs(d) < 1e-12) {
        if (o < lo || o > hi) miss = true;
        continue;
      }
      let t0 = (lo - o) / d;
      let t1 = (hi - o) / d;
      let s = -1;
      if (t0 > t1) {
        const t = t0;
        t0 = t1;
        t1 = t;
        s = 1;
      }
      if (t0 > enter) {
        enter = t0;
        axis = a;
        sign = s;
      }
      if (t1 < exit) exit = t1;
      if (enter > exit) miss = true;
    }
    if (!miss && enter < best) {
      best = enter;
      bestAxis = axis;
      bestSign = sign;
      out.entity = box.entity;
    }
  }
  if (best === Number.POSITIVE_INFINITY) return false;
  out.distance = best;
  out.point.x = origin.x + direction.x * best;
  out.point.y = origin.y + direction.y * best;
  out.point.z = origin.z + direction.z * best;
  out.normal.x = bestAxis === 0 ? bestSign : 0;
  out.normal.y = bestAxis === 1 ? bestSign : 0;
  out.normal.z = bestAxis === 2 ? bestSign : 0;
  if (bestAxis < 0) out.normal.y = 1; // started inside
  return true;
}

/** Closest box along a ray (origin-relative, unit direction). */
export function castFakeRay(
  scene: FakeScene,
  origin: Readonly<Vec3>,
  direction: Readonly<Vec3>,
  maxDistance: number,
  mask: number,
  exclude: EntityId | null,
  includeSensors: boolean,
  out: BackendHit,
): boolean {
  return castBoxes(scene, ZERO, origin, direction, maxDistance, mask, exclude, includeSensors, out);
}

/** First box hit by the shape's AABB swept along a unit direction. */
export function castFakeShape(
  scene: FakeScene,
  shape: QueryShape,
  origin: Readonly<Vec3>,
  direction: Readonly<Vec3>,
  maxDistance: number,
  mask: number,
  exclude: EntityId | null,
  includeSensors: boolean,
  out: BackendHit,
): boolean {
  const grow = shapeHalf(shape);
  return castBoxes(scene, grow, origin, direction, maxDistance, mask, exclude, includeSensors, out);
}

/** Boxes overlapping the shape's AABB at `position`, ascending, each once. */
export function overlapFake(
  scene: FakeScene,
  shape: QueryShape,
  position: Readonly<Vec3>,
  mask: number,
  exclude: EntityId | null,
  includeSensors: boolean,
  out: EntityId[],
): number {
  out.length = 0;
  const h = shapeHalf(shape);
  for (let i = 0; i < scene.boxCount; i++) {
    const box = scene.boxes[i]!;
    if (!eligible(box, mask, exclude, includeSensors)) continue;
    if (
      position.x + h.x < box.min.x || position.x - h.x > box.max.x ||
      position.y + h.y < box.min.y || position.y - h.y > box.max.y ||
      position.z + h.z < box.min.z || position.z - h.z > box.max.z
    ) continue;
    out.push(box.entity);
  }
  out.sort(ascending);
  return out.length;
}
