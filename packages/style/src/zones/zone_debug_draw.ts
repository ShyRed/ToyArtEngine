/**
 * Debug drawing of one Style Zone (M03 contract §4.9, `style.debugDraw`): the outer shape solid,
 * the inner falloff shell (where the weight reaches `zone.weight`) dashed. Allocation-free: every
 * point is a reused scratch vector.
 *
 * @module
 */

import type { ColorRef, DebugDraw, Vec3 } from "@toyart/core";
import type { ZoneShape } from "./zone_weight.ts";

/** Dashes per box edge or circle quarter. */
const DASHES = 6;
const CIRCLE_SEGMENTS = 48;

const size = { x: 0, y: 0, z: 0 };
const from = { x: 0, y: 0, z: 0 };
const to = { x: 0, y: 0, z: 0 };
const corner = { x: 0, y: 0, z: 0 };

/** Draws `zone` centered at `center`. */
export function drawStyleZone(
  debug: DebugDraw,
  zone: ZoneShape,
  center: Readonly<Vec3>,
  color: ColorRef,
): void {
  if (zone.shape === "sphere") {
    const radius = Math.max(zone.size.x, 0);
    debug.sphere(center, radius, color);
    const inner = radius - Math.max(zone.falloff, 0);
    if (inner > 0 && zone.falloff > 0) dashedSphere(debug, center, inner, color);
    return;
  }
  size.x = Math.max(zone.size.x, 0);
  size.y = Math.max(zone.size.y, 0);
  size.z = Math.max(zone.size.z, 0);
  debug.box(center, size, color);
  const falloff = Math.max(zone.falloff, 0);
  const hx = size.x / 2 - falloff;
  const hy = size.y / 2 - falloff;
  const hz = size.z / 2 - falloff;
  if (falloff > 0 && hx > 0 && hy > 0 && hz > 0) dashedBox(debug, center, hx, hy, hz, color);
}

/** The 12 edges of a box with half extents (hx, hy, hz), each drawn as dashes. */
function dashedBox(
  debug: DebugDraw,
  c: Readonly<Vec3>,
  hx: number,
  hy: number,
  hz: number,
  color: ColorRef,
): void {
  for (let axis = 0; axis < 3; axis++) {
    for (let a = -1; a <= 1; a += 2) {
      for (let b = -1; b <= 1; b += 2) {
        // Edge along `axis`; the two other axes sit at the corners a, b.
        setCorner(c, axis, a, b, -1, hx, hy, hz);
        const startX = corner.x, startY = corner.y, startZ = corner.z;
        setCorner(c, axis, a, b, 1, hx, hy, hz);
        dashedLine(debug, startX, startY, startZ, corner.x, corner.y, corner.z, color);
      }
    }
  }
}

function setCorner(
  c: Readonly<Vec3>,
  axis: number,
  a: number,
  b: number,
  along: number,
  hx: number,
  hy: number,
  hz: number,
): void {
  const sx = axis === 0 ? along : a;
  const sy = axis === 1 ? along : axis === 0 ? a : b;
  const sz = axis === 2 ? along : b;
  corner.x = c.x + sx * hx;
  corner.y = c.y + sy * hy;
  corner.z = c.z + sz * hz;
}

/** A line from (ax, ay, az) to (bx, by, bz) as DASHES dashes with gaps of the same length. */
function dashedLine(
  debug: DebugDraw,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  color: ColorRef,
): void {
  const steps = DASHES * 2;
  for (let i = 0; i < steps; i += 2) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    from.x = ax + (bx - ax) * t0;
    from.y = ay + (by - ay) * t0;
    from.z = az + (bz - az) * t0;
    to.x = ax + (bx - ax) * t1;
    to.y = ay + (by - ay) * t1;
    to.z = az + (bz - az) * t1;
    debug.line(from, to, color);
  }
}

/** Three dashed great circles (XY, XZ, YZ planes) of radius `r`. */
function dashedSphere(debug: DebugDraw, c: Readonly<Vec3>, r: number, color: ColorRef): void {
  for (let plane = 0; plane < 3; plane++) {
    for (let i = 0; i < CIRCLE_SEGMENTS; i += 2) {
      circlePoint(from, c, r, plane, (i / CIRCLE_SEGMENTS) * Math.PI * 2);
      circlePoint(to, c, r, plane, ((i + 1) / CIRCLE_SEGMENTS) * Math.PI * 2);
      debug.line(from, to, color);
    }
  }
}

function circlePoint(
  out: { x: number; y: number; z: number },
  c: Readonly<Vec3>,
  r: number,
  plane: number,
  angle: number,
): void {
  const u = Math.cos(angle) * r;
  const v = Math.sin(angle) * r;
  out.x = c.x + (plane === 2 ? 0 : u);
  out.y = c.y + (plane === 0 ? v : plane === 2 ? u : 0);
  out.z = c.z + (plane === 0 ? 0 : v);
}
