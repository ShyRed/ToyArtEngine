/**
 * Primitive `extrusion` (PROC-05; M11 contract §3.3): extrudes a simple outline in XZ upwards,
 * rounding the top and bottom rims; pivot at the outline's origin on y = 0.
 *
 * @module
 */

import type { Vec2 } from "@toyart/core";
import { normalize } from "../affine.ts";
import { MeshBuilder } from "../mesh_builder.ts";
import type { MeshData } from "../mesh_data.ts";
import {
  defaultBevel,
  PRIMITIVE_DEFAULTS,
  type PrimitiveBase,
  profileVertices,
  requireInteger,
  requireNonNegative,
  requirePositive,
  requireRange,
} from "./primitive_common.ts";
import { signedArea, triangulatePolygon } from "./triangulate.ts";

/** Options of {@link extrusion}. */
export interface ExtrusionOptions extends PrimitiveBase {
  /** A simple polygon in local XZ (Vec2 y → z), at least 3 points; either winding is accepted. */
  readonly outline: readonly Vec2[];
  readonly height: number;
  /** Rim radius; default from the principles.md bevel table. */
  readonly bevel?: number;
  /** Rim arc subdivisions (1..16, default 3). */
  readonly segments?: number;
}

/** One ring of the swept profile: inset from the outline, height, outward/up normal. */
interface ProfileStep {
  readonly inset: number;
  readonly y: number;
  readonly normal: Vec2;
}

/** Most a miter may stretch an inset at a sharp corner. */
const MAX_MITER = 3;

/** The outline swept from y = 0 to `height`, with flat caps and rounded rims. */
export function extrusion(o: ExtrusionOptions): MeshData {
  requireRange("extrusion", "outline length", o.outline.length, 3, 4096);
  requirePositive("extrusion", "height", o.height);
  const segments = o.segments ?? PRIMITIVE_DEFAULTS.bevelSegments;
  requireInteger("extrusion", "segments", segments, 1, 16);
  const outline = signedArea(o.outline) >= 0 ? [...o.outline] : [...o.outline].reverse();
  const requested = o.bevel ?? defaultBevel(Math.min(o.height, minimumWidth(outline)));
  requireNonNegative("extrusion", "bevel", requested);
  const bevel = Math.min(requested, o.height / 2);
  const profile = sweepProfile(bevel, o.height, segments);
  const { before, after } = profileVertices(outline, true);
  const miters = outline.map((_, i) => miterOf(outline, i));
  const builder = new MeshBuilder({ family: o.family });
  const slot = builder.slot(o.slot);
  const rings: { before: number[]; after: number[] }[] = [];
  let v = 0;
  profile.forEach((step, k) => {
    if (k > 0) v += Math.hypot(step.inset - profile[k - 1].inset, step.y - profile[k - 1].y);
    const ringBefore: number[] = [];
    const ringAfter: number[] = [];
    let u = 0;
    outline.forEach((point, i) => {
      if (i > 0) u += Math.hypot(point.x - outline[i - 1].x, point.y - outline[i - 1].y);
      const position = {
        x: point.x - miters[i].x * step.inset,
        y: step.y,
        z: point.y - miters[i].y * step.inset,
      };
      const add = (side: Vec2) =>
        builder.vertex(
          position,
          normalize(side.x * step.normal.x, step.normal.y, side.y * step.normal.x),
          { x: u, y: v },
          slot,
        );
      const b = add(before[i].normal);
      ringBefore.push(b);
      ringAfter.push(before[i].normal === after[i].normal ? b : add(after[i].normal));
    });
    rings.push({ before: ringBefore, after: ringAfter });
  });
  for (let k = 0; k + 1 < rings.length; k++) {
    for (let i = 0; i < outline.length; i++) {
      const next = (i + 1) % outline.length;
      builder.quad(
        rings[k].after[i],
        rings[k + 1].after[i],
        rings[k + 1].before[next],
        rings[k].before[next],
      );
    }
  }
  const capOutline = outline.map((point, i) => ({
    x: point.x - miters[i].x * bevel,
    y: point.y - miters[i].y * bevel,
  }));
  const triangles = triangulatePolygon(capOutline);
  for (const [y, normalY] of [[0, -1], [o.height, 1]] as const) {
    const first = builder.vertexCount;
    for (const point of capOutline) {
      builder.vertex({ x: point.x, y, z: point.y }, { x: 0, y: normalY, z: 0 }, point, slot);
    }
    for (let t = 0; t < triangles.length; t += 3) {
      if (normalY < 0) {
        builder.triangle(first + triangles[t], first + triangles[t + 1], first + triangles[t + 2]);
      } else {builder.triangle(
          first + triangles[t],
          first + triangles[t + 2],
          first + triangles[t + 1],
        );}
    }
  }
  return builder.build();
}

/** Bottom rim (down → out), then top rim (out → up); a bevel of 0 is a plain wall. */
function sweepProfile(bevel: number, height: number, segments: number): ProfileStep[] {
  if (bevel < 1e-9) {
    return [{ inset: 0, y: 0, normal: { x: 1, y: 0 } }, {
      inset: 0,
      y: height,
      normal: { x: 1, y: 0 },
    }];
  }
  const steps: ProfileStep[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * (Math.PI / 2);
    steps.push({
      inset: bevel - bevel * Math.sin(a),
      y: bevel - bevel * Math.cos(a),
      normal: { x: Math.sin(a), y: -Math.cos(a) },
    });
  }
  for (let i = 0; i <= segments; i++) {
    const b = (i / segments) * (Math.PI / 2);
    steps.push({
      inset: bevel - bevel * Math.cos(b),
      y: height - bevel + bevel * Math.sin(b),
      normal: { x: Math.cos(b), y: Math.sin(b) },
    });
  }
  return steps.filter((step, i) =>
    i === 0 || Math.hypot(step.inset - steps[i - 1].inset, step.y - steps[i - 1].y) > 1e-9
  );
}

/** The outward miter at vertex i, scaled so an inset of d moves both edges by d. */
function miterOf(outline: readonly Vec2[], i: number): Vec2 {
  const n = outline.length;
  const edgeNormal = (a: Vec2, b: Vec2): Vec2 => {
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.y - a.y) / length, y: -(b.x - a.x) / length };
  };
  const incoming = edgeNormal(outline[(i - 1 + n) % n], outline[i]);
  const outgoing = edgeNormal(outline[i], outline[(i + 1) % n]);
  const sum = { x: incoming.x + outgoing.x, y: incoming.y + outgoing.y };
  const length = Math.hypot(sum.x, sum.y) || 1;
  const bisector = { x: sum.x / length, y: sum.y / length };
  const cos = bisector.x * outgoing.x + bisector.y * outgoing.y;
  const scale = Math.min(MAX_MITER, 1 / Math.max(1e-6, cos));
  return { x: bisector.x * scale, y: bisector.y * scale };
}

/** A rough smallest width: twice the smallest distance from the centroid to an edge. */
function minimumWidth(outline: readonly Vec2[]): number {
  const cx = outline.reduce((sum, p) => sum + p.x, 0) / outline.length;
  const cy = outline.reduce((sum, p) => sum + p.y, 0) / outline.length;
  let best = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    best = Math.min(best, Math.abs((b.x - a.x) * (a.y - cy) - (a.x - cx) * (b.y - a.y)) / length);
  }
  return 2 * best;
}
