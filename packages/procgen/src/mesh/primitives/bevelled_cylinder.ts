/**
 * Primitive `bevelledCylinder` (PROC-05; M11 contract §3.3): a cylinder (or cone, or tapered
 * trunk) with rounded rims, pivot bottom-center.
 *
 * @module
 */

import type { Vec2 } from "@toyart/core";
import type { MeshData } from "../mesh_data.ts";
import { lathe } from "./lathe.ts";
import {
  defaultBevel,
  PRIMITIVE_DEFAULTS,
  type PrimitiveBase,
  requireInteger,
  requireNonNegative,
  requirePositive,
  requireRange,
} from "./primitive_common.ts";

/** Options of {@link bevelledCylinder}. */
export interface BevelledCylinderOptions extends PrimitiveBase {
  readonly radius: number;
  readonly height: number;
  /** Rim radius; default from the principles.md bevel table. */
  readonly bevel?: number;
  /** Default 12. */
  readonly radialSegments?: number;
  /** Default 3. */
  readonly bevelSegments?: number;
  /** Top radius factor 0..2 (cones, tapered trunks). Default 1. */
  readonly taper?: number;
}

/** A capped cylinder from y = 0 to `height` with bevelled bottom and top rims. */
export function bevelledCylinder(o: BevelledCylinderOptions): MeshData {
  requirePositive("bevelledCylinder", "radius", o.radius);
  requirePositive("bevelledCylinder", "height", o.height);
  const taper = o.taper ?? 1;
  requireRange("bevelledCylinder", "taper", taper, 0, 2);
  const bevelSegments = o.bevelSegments ?? PRIMITIVE_DEFAULTS.bevelSegments;
  requireInteger("bevelledCylinder", "bevelSegments", bevelSegments, 1, 16);
  const topRadius = o.radius * taper;
  const smallest = Math.min(2 * Math.max(o.radius, topRadius), o.height);
  const requested = o.bevel ?? defaultBevel(smallest);
  requireNonNegative("bevelledCylinder", "bevel", requested);
  const bottomBevel = Math.min(requested, o.radius * 0.5, o.height * 0.5);
  const topBevel = Math.min(requested, topRadius * 0.5, o.height * 0.5);
  const profile: Vec2[] = [{ x: 0, y: 0 }];
  arc(profile, o.radius - bottomBevel, bottomBevel, bottomBevel, -90, 0, bevelSegments);
  arc(profile, topRadius - topBevel, o.height - topBevel, topBevel, 0, 90, bevelSegments);
  profile.push({ x: 0, y: o.height });
  return lathe({
    slot: o.slot,
    family: o.family,
    profile: dedupe(profile),
    segments: o.radialSegments ?? PRIMITIVE_DEFAULTS.radialSegments,
  });
}

/** Appends an arc of `segments` steps around (cx, cy) from `fromDeg` to `toDeg` (0 = +radius). */
export function arc(
  out: Vec2[],
  cx: number,
  cy: number,
  radius: number,
  fromDeg: number,
  toDeg: number,
  segments: number,
): void {
  const steps = radius > 1e-9 ? segments : 0;
  for (let i = 0; i <= steps; i++) {
    const angle = ((fromDeg + ((toDeg - fromDeg) * i) / Math.max(1, steps)) * Math.PI) / 180;
    out.push({ x: Math.max(0, cx + radius * Math.cos(angle)), y: cy + radius * Math.sin(angle) });
  }
}

/** Drops consecutive duplicate points. */
export function dedupe(points: readonly Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (last !== undefined && Math.hypot(last.x - point.x, last.y - point.y) < 1e-7) continue;
    out.push(point);
  }
  return out;
}
