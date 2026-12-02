/**
 * Kit slab helper (internal): a rounded box between two corners whose chosen sides are flush
 * (unbevelled), so neighbouring Kit Pieces meet without a groove.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { MeshData } from "../mesh/mesh_data.ts";
import { roundedBox } from "../mesh/primitives/rounded_box.ts";

/** Which faces of a slab are flush: they reach the box side exactly, without a bevel. */
export interface FlushSides {
  readonly xMin?: boolean;
  readonly xMax?: boolean;
  readonly zMin?: boolean;
  readonly zMax?: boolean;
}

/** Options of {@link kitSlab}. */
export interface KitSlabOptions {
  readonly min: Vec3;
  readonly max: Vec3;
  readonly radius: number;
  readonly segments: number;
  readonly slot: string;
  readonly family: string;
  readonly flush?: FlushSides;
}

/**
 * A rounded box filling [min, max]. A flush side is built by extending the box by the radius on
 * that side and clamping the extra bevel back onto the side plane, so the top stays flat right up
 * to the edge (the collapsed bevel lies in the plane, hidden by the neighbour).
 */
export function kitSlab(o: KitSlabOptions): MeshData {
  const size = { x: o.max.x - o.min.x, y: o.max.y - o.min.y, z: o.max.z - o.min.z };
  const radius = Math.max(0, Math.min(o.radius, size.x / 2, size.y / 2, size.z / 2));
  const flush = o.flush ?? {};
  const extend = (on: boolean | undefined) => (on === true ? radius : 0);
  const min = { x: o.min.x - extend(flush.xMin), z: o.min.z - extend(flush.zMin) };
  const max = { x: o.max.x + extend(flush.xMax), z: o.max.z + extend(flush.zMax) };
  const box = roundedBox({
    slot: o.slot,
    family: o.family,
    size: { x: max.x - min.x, y: size.y, z: max.z - min.z },
    radius,
    segments: o.segments,
  });
  const positions = box.positions;
  const offset = { x: (min.x + max.x) / 2, y: o.min.y, z: (min.z + max.z) / 2 };
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = clamp(positions[i] + offset.x, o.min.x, o.max.x);
    positions[i + 1] += offset.y;
    positions[i + 2] = clamp(positions[i + 2] + offset.z, o.min.z, o.max.z);
  }
  return box;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}
