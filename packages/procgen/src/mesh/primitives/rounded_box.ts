/**
 * Primitive `roundedBox` (PROC-05; M11 contract §3.3): a box with rounded edges and corners,
 * pivot bottom-center.
 *
 * Each face is a grid whose sample lines sit where the bevel arc reaches equal angle steps, so
 * the arc subdivision is even; a surface point is pulled onto the rounded shell by clamping it to
 * the inner box and pushing it out by the radius along the clamp direction.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import { normalize } from "../affine.ts";
import { MeshBuilder } from "../mesh_builder.ts";
import type { MeshData } from "../mesh_data.ts";
import {
  defaultBevel,
  PRIMITIVE_DEFAULTS,
  type PrimitiveBase,
  requireInteger,
  requireNonNegative,
  requirePositive,
} from "./primitive_common.ts";

/** Options of {@link roundedBox}. */
export interface RoundedBoxOptions extends PrimitiveBase {
  readonly size: Vec3;
  /** Edge radius; default from the principles.md bevel table; at most half the smallest side. */
  readonly radius?: number;
  /** Bevel arc subdivisions over 90° (2..16, default 3). */
  readonly segments?: number;
}

/** Faces as (normal axis, sign, u axis, v axis) with u × v = normal. */
const FACES: readonly (readonly [number, number, number, number])[] = [
  [0, 1, 1, 2],
  [0, -1, 2, 1],
  [1, 1, 2, 0],
  [1, -1, 0, 2],
  [2, 1, 0, 1],
  [2, -1, 1, 0],
];

/** A box of `size` from y = 0 to size.y, centered in X and Z, with rounded edges. */
export function roundedBox(o: RoundedBoxOptions): MeshData {
  requirePositive("roundedBox", "size.x", o.size.x);
  requirePositive("roundedBox", "size.y", o.size.y);
  requirePositive("roundedBox", "size.z", o.size.z);
  const segments = o.segments ?? PRIMITIVE_DEFAULTS.bevelSegments;
  requireInteger("roundedBox", "segments", segments, 2, 16);
  const smallest = Math.min(o.size.x, o.size.y, o.size.z);
  const requested = o.radius ?? defaultBevel(smallest);
  requireNonNegative("roundedBox", "radius", requested);
  const radius = Math.min(requested, smallest / 2);
  const half = [o.size.x / 2, o.size.y / 2, o.size.z / 2];
  const inner = half.map((h) => h - radius);
  const samples = half.map((h, axis) => axisSamples(h, inner[axis], radius, segments));
  const builder = new MeshBuilder({ family: o.family });
  const slot = builder.slot(o.slot);
  for (const [axis, sign, uAxis, vAxis] of FACES) {
    const us = samples[uAxis];
    const vs = samples[vAxis];
    const first = builder.vertexCount;
    for (const v of vs) {
      for (const u of us) {
        const surface = [0, 0, 0];
        surface[axis] = sign * half[axis];
        surface[uAxis] = u;
        surface[vAxis] = v;
        const clamped = surface.map((value, i) => Math.max(-inner[i], Math.min(inner[i], value)));
        const faceNormal = [0, 0, 0];
        faceNormal[axis] = sign;
        const direction = surface.map((value, i) => value - clamped[i]);
        const pushed = Math.hypot(direction[0], direction[1], direction[2]) > 1e-12;
        const normal = pushed
          ? normalize(direction[0], direction[1], direction[2])
          : { x: faceNormal[0], y: faceNormal[1], z: faceNormal[2] };
        const position = {
          x: clamped[0] + normal.x * radius,
          y: clamped[1] + normal.y * radius + half[1],
          z: clamped[2] + normal.z * radius,
        };
        const p = [position.x, position.y, position.z];
        builder.vertex(position, normal, { x: p[uAxis], y: p[vAxis] }, slot);
      }
    }
    const row = us.length;
    for (let j = 0; j + 1 < vs.length; j++) {
      for (let i = 0; i + 1 < us.length; i++) {
        const a = first + j * row + i;
        builder.quad(a, a + 1, a + row + 1, a + row);
      }
    }
  }
  return builder.build();
}

/**
 * Sample coordinates along one axis: the bevel arc at equal angle steps on both ends (from the
 * face edge at 45° to the flat part at 0°), deduplicated.
 */
function axisSamples(half: number, inner: number, radius: number, segments: number): number[] {
  const angles: number[] = [];
  for (let k = 0; (k * 90) / segments < 45 - 1e-9; k++) angles.push((k * Math.PI) / 2 / segments);
  angles.push(Math.PI / 4);
  const positive = angles.map((angle) => Math.min(half, inner + radius * Math.tan(angle)));
  const all = [...positive.map((value) => -value).reverse(), ...positive];
  const out: number[] = [];
  for (const value of all) {
    if (out.length === 0 || value - out[out.length - 1] > 1e-7) out.push(value);
  }
  return out;
}
