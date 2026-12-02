/**
 * Primitive `lathe` (PROC-05; M11 contract §3.3): revolves a profile of (radius, y) points around
 * +Y. bevelledCylinder and pill are lathes of their profiles.
 *
 * @module
 */

import type { Vec2 } from "@toyart/core";
import { MeshBuilder } from "../mesh_builder.ts";
import type { MeshData } from "../mesh_data.ts";
import {
  PRIMITIVE_DEFAULTS,
  type PrimitiveBase,
  type ProfileVertex,
  profileVertices,
  requireInteger,
  requireNonNegative,
  requireRange,
} from "./primitive_common.ts";

/**
 * Revolves `profile` (x = radius ≥ 0, y = height; listed bottom to top, outside first, so the
 * surface faces outwards) around +Y with `segments` radial steps (default 12). Smooth normals,
 * hard edges where the profile turns more than 50°. UV u = arc length at the ring, v = profile
 * length, both in meters. A profile point with radius 0 closes the surface (caps).
 */
export function lathe(
  o: PrimitiveBase & { readonly profile: readonly Vec2[]; readonly segments?: number },
): MeshData {
  const segments = o.segments ?? PRIMITIVE_DEFAULTS.radialSegments;
  requireInteger("lathe", "segments", segments, 3, 256);
  requireRange("lathe", "profile length", o.profile.length, 2, 4096);
  o.profile.forEach((point, index) => {
    requireNonNegative("lathe", `profile[${index}].x`, point.x);
    requireRange("lathe", `profile[${index}].y`, point.y, -1e6, 1e6);
  });
  const builder = new MeshBuilder({ family: o.family });
  const slot = builder.slot(o.slot);
  const { before, after } = profileVertices(o.profile, false);
  let v = 0;
  for (let i = 0; i + 1 < o.profile.length; i++) {
    const a = after[i];
    const b = before[i + 1];
    const segmentLength = Math.hypot(b.point.x - a.point.x, b.point.y - a.point.y);
    if (segmentLength < 1e-9) continue;
    const lower = ring(builder, a, segments, slot, v);
    const upper = ring(builder, b, segments, slot, v + segmentLength);
    for (let j = 0; j < segments; j++) {
      if (a.point.x < 1e-9) builder.triangle(lower + j, upper + j + 1, upper + j);
      else if (b.point.x < 1e-9) builder.triangle(lower + j, lower + j + 1, upper + j);
      else builder.quad(lower + j, lower + j + 1, upper + j + 1, upper + j);
    }
    v += segmentLength;
  }
  return builder.build();
}

/** Adds one ring of `segments + 1` vertices (seam duplicated for uvs); returns the first index. */
function ring(
  builder: MeshBuilder,
  vertex: ProfileVertex,
  segments: number,
  slot: number,
  v: number,
): number {
  const first = builder.vertexCount;
  const { point, normal } = vertex;
  for (let j = 0; j <= segments; j++) {
    const angle = (j / segments) * Math.PI * 2;
    const sin = j === segments ? 0 : Math.sin(angle);
    const cos = j === segments ? 1 : Math.cos(angle);
    builder.vertex(
      { x: point.x * sin, y: point.y, z: point.x * cos },
      { x: normal.x * sin, y: normal.y, z: normal.x * cos },
      { x: angle * point.x, y: v },
      slot,
    );
  }
  return first;
}
