/**
 * The M02 debug draw primitives (M02 contract §3.6) as segment generators: oriented box (12
 * segments), circle (16) and Y-up capsule (68). `debug_draw.ts` reserves room for the whole shape
 * first (drop-whole rule, TAE1304) and then calls these with its buffer as the sink.
 *
 * Every function is allocation-free. Points travel through one module-level Float64Array, never as
 * call arguments or module-level `let`s: V8 allocates a heap number when a fractional number is
 * stored in a `let` binding shared between functions, or passed to a call it did not inline.
 *
 * @module
 */

import type { ColorRef, Quat, Vec3 } from "../ecs/schema.ts";

/** Receives line segments (the debug draw buffer). */
export interface SegmentSink {
  /** Record the segment from `points[from..from+2]` to `points[to..to+2]`. */
  segmentFrom(points: Float64Array, from: number, to: number, color: ColorRef | undefined): void;
}

/** Segments of an oriented box. */
export const ORIENTED_BOX_SEGMENTS = 12;
/** Segments of a circle. */
export const CIRCLE_SEGMENTS = 16;
/** Segments of each half circle of a capsule cap. */
const CAP_ARC_SEGMENTS = 8;
/** Segments of a capsule: 2 circles, 4 side lines, 4 half circles. */
export const CAPSULE_SEGMENTS = 2 * CIRCLE_SEGMENTS + 4 + 4 * CAP_ARC_SEGMENTS;

/** Corner signs of a box in the M01 `box` edge order: bottom rectangle, top rectangle, verticals. */
const BOX_EDGES: readonly (readonly [number, number, number, number, number, number])[] = [
  [-1, -1, -1, 1, -1, -1],
  [1, -1, -1, 1, -1, 1],
  [1, -1, 1, -1, -1, 1],
  [-1, -1, 1, -1, -1, -1],
  [-1, 1, -1, 1, 1, -1],
  [1, 1, -1, 1, 1, 1],
  [1, 1, 1, -1, 1, 1],
  [-1, 1, 1, -1, 1, -1],
  [-1, -1, -1, -1, 1, -1],
  [1, -1, -1, 1, 1, -1],
  [1, -1, 1, 1, 1, 1],
  [-1, -1, 1, -1, 1, 1],
];

/**
 * Scratch numbers: three points of 3 numbers (the local input of {@link rotatePoint} and two World
 * points), then the capsule's radius and half straight length.
 */
const scratch = new Float64Array(11);
/** The local point {@link rotatePoint} reads. */
const LOCAL = 0;
/** The start of the segment being built. */
const FROM = 3;
/** The end of the segment being built ({@link rotatePoint} writes here). */
const TO = 6;
/** The capsule radius. */
const RADIUS = 9;
/** Half the length of the capsule's straight part. */
const HALF = 10;

/** Set the local point (in the shape's own frame, before rotation). */
function setLocal(x: number, y: number, z: number): void {
  scratch[LOCAL] = x;
  scratch[LOCAL + 1] = y;
  scratch[LOCAL + 2] = z;
}

/**
 * `center + rotation * local` into the TO point, using v' = v + 2w(q × v) + 2 q × (q × v). The
 * rotation is used as given (callers pass unit quaternions, as the `quat` field kind requires).
 */
function rotatePoint(center: Readonly<Vec3>, q: Readonly<Quat>): void {
  const x = scratch[LOCAL];
  const y = scratch[LOCAL + 1];
  const z = scratch[LOCAL + 2];
  const tx = 2 * (q.y * z - q.z * y);
  const ty = 2 * (q.z * x - q.x * z);
  const tz = 2 * (q.x * y - q.y * x);
  scratch[TO] = center.x + x + q.w * tx + (q.y * tz - q.z * ty);
  scratch[TO + 1] = center.y + y + q.w * ty + (q.z * tx - q.x * tz);
  scratch[TO + 2] = center.z + z + q.w * tz + (q.x * ty - q.y * tx);
}

/** The last TO point becomes the FROM point of the next segment. */
function keepAsFrom(): void {
  scratch[FROM] = scratch[TO];
  scratch[FROM + 1] = scratch[TO + 1];
  scratch[FROM + 2] = scratch[TO + 2];
}

/** A box of full `size` around `center`, rotated by `rotation`: 12 segments. */
export function orientedBoxSegments(
  sink: SegmentSink,
  center: Readonly<Vec3>,
  size: Readonly<Vec3>,
  rotation: Readonly<Quat>,
  color: ColorRef | undefined,
): void {
  for (let i = 0; i < BOX_EDGES.length; i++) {
    const edge = BOX_EDGES[i];
    setLocal(edge[0] * size.x / 2, edge[1] * size.y / 2, edge[2] * size.z / 2);
    rotatePoint(center, rotation);
    keepAsFrom();
    setLocal(edge[3] * size.x / 2, edge[4] * size.y / 2, edge[5] * size.z / 2);
    rotatePoint(center, rotation);
    sink.segmentFrom(scratch, FROM, TO, color);
  }
}

/**
 * A circle of 16 segments around `center` in the plane with normal `axis` (normalized here; a zero
 * axis draws in the ground plane, normal +Y).
 */
export function circleSegments(
  sink: SegmentSink,
  center: Readonly<Vec3>,
  axis: Readonly<Vec3>,
  radius: number,
  color: ColorRef | undefined,
): void {
  let nx = axis.x;
  let ny = axis.y;
  let nz = axis.z;
  const length = Math.sqrt(nx * nx + ny * ny + nz * nz);
  if (length === 0) {
    nx = 0;
    ny = 1;
    nz = 0;
  } else {
    nx /= length;
    ny /= length;
    nz /= length;
  }
  // u = normalize(n × h) with the helper h = +Y, or +X when n is nearly vertical; v = n × u.
  const helperIsY = Math.abs(ny) < 0.9;
  const hx = helperIsY ? 0 : 1;
  const hy = helperIsY ? 1 : 0;
  let ux = -nz * hy;
  let uy = nz * hx;
  let uz = nx * hy - ny * hx;
  const uLength = Math.sqrt(ux * ux + uy * uy + uz * uz);
  ux /= uLength;
  uy /= uLength;
  uz /= uLength;
  const vx = ny * uz - nz * uy;
  const vy = nz * ux - nx * uz;
  const vz = nx * uy - ny * ux;
  const step = (Math.PI * 2) / CIRCLE_SEGMENTS;
  scratch[TO] = center.x + ux * radius;
  scratch[TO + 1] = center.y + uy * radius;
  scratch[TO + 2] = center.z + uz * radius;
  for (let i = 1; i <= CIRCLE_SEGMENTS; i++) {
    keepAsFrom();
    const c = Math.cos(i * step) * radius;
    const s = Math.sin(i * step) * radius;
    scratch[TO] = center.x + ux * c + vx * s;
    scratch[TO + 1] = center.y + uy * c + vy * s;
    scratch[TO + 2] = center.z + uz * c + vz * s;
    sink.segmentFrom(scratch, FROM, TO, color);
  }
}

/**
 * A Y-up capsule of total `height` (caps included) and `radius` around `center`, rotated by
 * `rotation`: a circle at each end of the straight part, 4 side lines, and 4 half circles (two per
 * cap, in the local XY and ZY planes): 68 segments. A height below `2 * radius` draws a sphere-like
 * capsule with no straight part.
 */
export function capsuleSegments(
  sink: SegmentSink,
  center: Readonly<Vec3>,
  rotation: Readonly<Quat>,
  radius: number,
  height: number,
  color: ColorRef | undefined,
): void {
  // The helpers read the radius and the half length of the straight part from the scratch array.
  scratch[RADIUS] = radius;
  scratch[HALF] = Math.max(0, height / 2 - radius);
  capsuleRing(sink, center, rotation, 1, color);
  capsuleRing(sink, center, rotation, -1, color);
  for (let side = 0; side < 4; side++) capsuleSide(sink, center, rotation, side, color);
  for (let arc = 0; arc < 4; arc++) {
    // Arcs 0 and 1 close the top cap, 2 and 3 the bottom one; even arcs lie in the local XY plane,
    // odd arcs in the local ZY plane.
    capsuleCapArc(sink, center, rotation, arc < 2 ? 1 : -1, arc % 2 === 0, color);
  }
}

/** The capsule's circle at the top (`end` 1) or bottom (`end` -1) of its straight part: 16 segments. */
function capsuleRing(
  sink: SegmentSink,
  center: Readonly<Vec3>,
  rotation: Readonly<Quat>,
  end: 1 | -1,
  color: ColorRef | undefined,
): void {
  const radius = scratch[RADIUS];
  const y = end * scratch[HALF];
  const step = (Math.PI * 2) / CIRCLE_SEGMENTS;
  setLocal(radius, y, 0);
  rotatePoint(center, rotation);
  for (let i = 1; i <= CIRCLE_SEGMENTS; i++) {
    keepAsFrom();
    setLocal(Math.cos(i * step) * radius, y, Math.sin(i * step) * radius);
    rotatePoint(center, rotation);
    sink.segmentFrom(scratch, FROM, TO, color);
  }
}

/** One of the 4 side lines of the straight part, at local +X, -X, +Z or -Z (`side` 0 to 3). */
function capsuleSide(
  sink: SegmentSink,
  center: Readonly<Vec3>,
  rotation: Readonly<Quat>,
  side: number,
  color: ColorRef | undefined,
): void {
  const radius = scratch[RADIUS];
  const half = scratch[HALF];
  const x = side === 0 ? radius : side === 1 ? -radius : 0;
  const z = side === 2 ? radius : side === 3 ? -radius : 0;
  setLocal(x, half, z);
  rotatePoint(center, rotation);
  keepAsFrom();
  setLocal(x, -half, z);
  rotatePoint(center, rotation);
  sink.segmentFrom(scratch, FROM, TO, color);
}

/** A half circle of 8 segments over the top (`up` 1) or bottom (`up` -1) cap. */
function capsuleCapArc(
  sink: SegmentSink,
  center: Readonly<Vec3>,
  rotation: Readonly<Quat>,
  up: 1 | -1,
  inXY: boolean,
  color: ColorRef | undefined,
): void {
  const radius = scratch[RADIUS];
  const baseY = up * scratch[HALF];
  const step = Math.PI / CAP_ARC_SEGMENTS;
  setLocal(inXY ? radius : 0, baseY, inXY ? 0 : radius);
  rotatePoint(center, rotation);
  for (let i = 1; i <= CAP_ARC_SEGMENTS; i++) {
    keepAsFrom();
    const across = Math.cos(i * step) * radius;
    const along = baseY + up * Math.sin(i * step) * radius;
    setLocal(inXY ? across : 0, along, inXY ? 0 : across);
    rotatePoint(center, rotation);
    sink.segmentFrom(scratch, FROM, TO, color);
  }
}
