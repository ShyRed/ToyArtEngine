/**
 * Shared pieces of the mesh primitives (PROC-05; M11 contract §3.3): the base options, TUNED
 * defaults, the principles.md bevel table and argument checks.
 *
 * @module
 */

import type { Vec2 } from "@toyart/core";
import { procgenErrors } from "../../procgen_errors.ts";

/** Options every primitive takes: the Palette Slot and the Material Family of the part. */
export interface PrimitiveBase {
  readonly slot: string;
  readonly family: string;
}

/** TUNED subdivision defaults of the primitives. */
export const PRIMITIVE_DEFAULTS = {
  /** Bevel arc subdivisions of roundedBox and extrusion (principles.md §2.1: 3 high). */
  bevelSegments: 3,
  /** Radial segments of bevelledCylinder and lathe. */
  radialSegments: 12,
  /** Hemisphere subdivisions of pill. */
  pillSegments: 4,
  /** Icosphere subdivisions of blob. */
  blobDetail: 2,
  /** Profile turn above which lathe and extrusion keep a hard edge (degrees). */
  creaseDegrees: 50,
} as const;

/**
 * The default bevel radius for an object whose smallest bounding-box dimension is `d`
 * (principles.md §2.1): small props (< 0.5 m) 15 %, at least 1 cm; medium props (0.5–2 m) 10 %,
 * at least 3 cm; larger objects 4 %, at least 10 cm; never more than half of `d`.
 */
export function defaultBevel(d: number): number {
  let radius: number;
  if (d < 0.5) radius = Math.max(0.01, 0.15 * d);
  else if (d <= 2) radius = Math.max(0.03, 0.10 * d);
  else radius = Math.max(0.10, 0.04 * d);
  return Math.min(radius, d / 2);
}

/** Throws TAE7910 naming the primitive and field unless `value` is finite and > 0. */
export function requirePositive(primitive: string, field: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw procgenErrors.invalidMeshData({
      source: primitive,
      reason: `${field} must be a finite number > 0, got ${String(value)}`,
    });
  }
}

/** Throws TAE7910 unless `value` is finite and >= 0. */
export function requireNonNegative(primitive: string, field: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw procgenErrors.invalidMeshData({
      source: primitive,
      reason: `${field} must be a finite number >= 0, got ${String(value)}`,
    });
  }
}

/** Throws TAE7910 unless `value` is an integer within [min, max]. */
export function requireInteger(
  primitive: string,
  field: string,
  value: number,
  min: number,
  max: number,
): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw procgenErrors.invalidMeshData({
      source: primitive,
      reason: `${field} must be an integer in ${min}..${max}, got ${String(value)}`,
    });
  }
}

/** A point of a revolved or swept profile with its outward 2D normal (in, up). */
export interface ProfileVertex {
  readonly point: Vec2;
  readonly normal: Vec2;
}

/**
 * Splits a polyline into vertices with normals: each point gets a `before` and an `after`
 * vertex, equal (averaged normal) unless the turn exceeds `creaseDegrees`. Segment i uses
 * `after[i]` and `before[i + 1]`. The outward normal of a segment d = (dx, dy) is (dy, −dx).
 */
export function profileVertices(
  points: readonly Vec2[],
  closed: boolean,
  creaseDegrees: number = PRIMITIVE_DEFAULTS.creaseDegrees,
): { before: ProfileVertex[]; after: ProfileVertex[] } {
  const count = points.length;
  const segmentNormal = (i: number): Vec2 => {
    const a = points[i];
    const b = points[(i + 1) % count];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.y - a.y) / length, y: -(b.x - a.x) / length };
  };
  const segments = closed ? count : count - 1;
  const normals = Array.from({ length: segments }, (_, i) => segmentNormal(i));
  const cosCrease = Math.cos((creaseDegrees * Math.PI) / 180);
  const before: ProfileVertex[] = [];
  const after: ProfileVertex[] = [];
  for (let i = 0; i < count; i++) {
    const incoming = closed ? normals[(i - 1 + count) % count] : normals[i - 1];
    const outgoing = closed ? normals[i % count] : normals[i];
    const point = points[i];
    if (incoming === undefined || outgoing === undefined) {
      const only = (incoming ?? outgoing)!;
      before.push({ point, normal: only });
      after.push({ point, normal: only });
      continue;
    }
    const dot = incoming.x * outgoing.x + incoming.y * outgoing.y;
    if (dot < cosCrease) {
      before.push({ point, normal: incoming });
      after.push({ point, normal: outgoing });
    } else {
      const sum = { x: incoming.x + outgoing.x, y: incoming.y + outgoing.y };
      const length = Math.hypot(sum.x, sum.y) || 1;
      const normal = { x: sum.x / length, y: sum.y / length };
      before.push({ point, normal });
      after.push({ point, normal });
    }
  }
  return { before, after };
}

/** Throws TAE7910 unless `value` is a finite number within [min, max]. */
export function requireRange(
  primitive: string,
  field: string,
  value: number,
  min: number,
  max: number,
): void {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw procgenErrors.invalidMeshData({
      source: primitive,
      reason: `${field} must be a number in ${min}..${max}, got ${String(value)}`,
    });
  }
}
