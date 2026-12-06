/**
 * Body extents for the platformer enemy helpers (M16 contract §12): an upright box around an
 * Entity from its Character Controller capsule (feet at `position.y − height/2`) or its collider's
 * primitive shape (offset and `transform.scale` included), so stomps and contact damage can tell
 * "touching" and "landing on top" from simulation state alone. Allocation-free.
 *
 * @module
 */

import type { Entity } from "@toyart/core";

/** An upright box: horizontal radius, half height and centre. */
export interface BodyExtents {
  /** Horizontal radius (m). */
  radius: number;
  /** Half height (m). */
  halfHeight: number;
  /** World Position of the centre. */
  x: number;
  y: number;
  z: number;
}

/** Bodies closer than this count as touching (m, TUNED): resting contact leaves a small gap. */
export const TOUCH_SLOP_M = 0.08;
/** Extents of an Entity without a controller or primitive collider (m). */
const DEFAULT_HALF = 0.5;

/** Writes the extents of `entity` (which has a transform) into `out`; returns `out`. */
export function bodyExtents(entity: Entity, out: BodyExtents): BodyExtents {
  const transform = entity.transform!;
  const position = transform.position;
  out.x = position.x;
  out.y = position.y;
  out.z = position.z;
  const controller = entity.characterController;
  if (controller !== undefined) {
    out.radius = controller.radius;
    out.halfHeight = controller.height / 2;
    return out;
  }
  out.radius = DEFAULT_HALF;
  out.halfHeight = DEFAULT_HALF;
  const collider = entity.collider;
  if (collider === undefined) return out;
  const scale = transform.scale;
  const horizontal = Math.max(Math.abs(scale.x), Math.abs(scale.z));
  const vertical = Math.abs(scale.y);
  const shape = collider.shape;
  switch (shape.kind) {
    case "box":
      out.radius = (Math.max(shape.size.x, shape.size.z) / 2) * horizontal;
      out.halfHeight = (shape.size.y / 2) * vertical;
      break;
    case "sphere":
      out.radius = shape.radius * horizontal;
      out.halfHeight = shape.radius * vertical;
      break;
    case "capsule":
    case "cylinder":
      out.radius = shape.radius * horizontal;
      out.halfHeight = (shape.height / 2) * vertical;
      break;
  }
  out.y += collider.offset.position.y;
  return out;
}

/** True when two upright boxes overlap or are within {@link TOUCH_SLOP_M}. */
export function touching(a: BodyExtents, b: BodyExtents): boolean {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  const reach = a.radius + b.radius + TOUCH_SLOP_M;
  if (dx * dx + dz * dz > reach * reach) return false;
  return Math.abs(a.y - b.y) <= a.halfHeight + b.halfHeight + TOUCH_SLOP_M;
}

/** A fresh extents record (allocate once, reuse). */
export function createBodyExtents(): BodyExtents {
  return { radius: 0, halfHeight: 0, x: 0, y: 0, z: 0 };
}
