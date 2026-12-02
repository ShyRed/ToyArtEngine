/**
 * Primitive `pill` (PROC-05; M11 contract §3.3): a capsule standing on +Y, pivot bottom-center.
 *
 * @module
 */

import type { Vec2 } from "@toyart/core";
import type { MeshData } from "../mesh_data.ts";
import { arc, dedupe } from "./bevelled_cylinder.ts";
import { lathe } from "./lathe.ts";
import {
  PRIMITIVE_DEFAULTS,
  type PrimitiveBase,
  requireInteger,
  requirePositive,
} from "./primitive_common.ts";

/**
 * A capsule of `radius` whose total height is `length` (at least 2 × radius: shorter is a
 * sphere). `segments` subdivides each hemisphere (default 4); 12 radial steps.
 */
export function pill(
  o: PrimitiveBase & {
    readonly radius: number;
    readonly length: number;
    readonly segments?: number;
  },
): MeshData {
  requirePositive("pill", "radius", o.radius);
  requirePositive("pill", "length", o.length);
  const segments = o.segments ?? PRIMITIVE_DEFAULTS.pillSegments;
  requireInteger("pill", "segments", segments, 1, 32);
  const body = Math.max(0, o.length - 2 * o.radius);
  const profile: Vec2[] = [];
  arc(profile, 0, o.radius, o.radius, -90, 0, segments);
  arc(profile, 0, o.radius + body, o.radius, 0, 90, segments);
  return lathe({
    slot: o.slot,
    family: o.family,
    profile: dedupe(profile),
    segments: PRIMITIVE_DEFAULTS.radialSegments,
  });
}
