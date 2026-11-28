import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { Quat, Vec3 } from "../ecs/schema.ts";
import { createDebugDraw, type DebugDrawBuffer } from "./debug_draw.ts";

const origin = { x: 0, y: 0, z: 0 };
const identity = { x: 0, y: 0, z: 0, w: 1 };
const EPSILON = 1e-12;

/** Rotation of `degrees` about a unit axis. */
function rotation(axis: Vec3, degrees: number): Quat {
  const half = (degrees * Math.PI) / 360;
  const s = Math.sin(half);
  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: Math.cos(half) };
}

/** Every segment of a buffer as [from, to]. */
function segmentsOf(buffer: DebugDrawBuffer): [Vec3, Vec3][] {
  const result: [Vec3, Vec3][] = [];
  const p = buffer.segmentPositions;
  for (let i = 0; i < buffer.segmentCount; i++) {
    const o = i * 6;
    result.push([{ x: p[o], y: p[o + 1], z: p[o + 2] }, { x: p[o + 3], y: p[o + 4], z: p[o + 5] }]);
  }
  return result;
}

function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function points(segments: [Vec3, Vec3][]): Vec3[] {
  return segments.flat();
}

/** Distance from `p` to the segment between `a` and `b`. */
function distanceToSegment(p: Vec3, a: Vec3, b: Vec3): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const lengthSquared = abx * abx + aby * aby + abz * abz;
  const projected = ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / lengthSquared;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, projected));
  return distance(p, { x: a.x + abx * t, y: a.y + aby * t, z: a.z + abz * t });
}

Deno.test("an unrotated oriented box (and box()) draws the axis-aligned box edges in M01 order", () => {
  const center = { x: 10, y: -2, z: 0.5 };
  const size = { x: 2, y: 4, z: 6 };
  const [x0, x1, y0, y1, z0, z1] = [9, 11, -4, 0, -2.5, 3.5];
  // Bottom rectangle, top rectangle, then the four vertical edges.
  const expected = [
    [x0, y0, z0, x1, y0, z0],
    [x1, y0, z0, x1, y0, z1],
    [x1, y0, z1, x0, y0, z1],
    [x0, y0, z1, x0, y0, z0],
    [x0, y1, z0, x1, y1, z0],
    [x1, y1, z0, x1, y1, z1],
    [x1, y1, z1, x0, y1, z1],
    [x0, y1, z1, x0, y1, z0],
    [x0, y0, z0, x0, y1, z0],
    [x1, y0, z0, x1, y1, z0],
    [x1, y0, z1, x1, y1, z1],
    [x0, y0, z1, x0, y1, z1],
  ].flat();
  for (const drawShape of ["box", "orientedBox"] as const) {
    const draw = createDebugDraw({ enabled: true });
    if (drawShape === "box") draw.box(center, size);
    else draw.orientedBox(center, size, identity);
    const positions = [...draw.buffers.frame.segmentPositions.subarray(0, 72)];
    positions.forEach((value, i) =>
      assertEquals(value + 0, expected[i] + 0, `${drawShape} [${i}]`)
    );
  }
});

Deno.test("an oriented box keeps its full size along its rotated axes", () => {
  const draw = createDebugDraw({ enabled: true });
  const size = { x: 2, y: 4, z: 6 };
  draw.orientedBox({ x: 1, y: 0, z: 0 }, size, rotation({ x: 0, y: 1, z: 0 }, 90));
  const all = points(segmentsOf(draw.buffers.frame));
  // A quarter turn about Y swaps the X and Z extents.
  assertAlmostEquals(Math.min(...all.map((p) => p.x)), 1 - 3, EPSILON);
  assertAlmostEquals(Math.max(...all.map((p) => p.x)), 1 + 3, EPSILON);
  assertAlmostEquals(Math.max(...all.map((p) => p.y)), 2, EPSILON);
  assertAlmostEquals(Math.max(...all.map((p) => p.z)), 1, EPSILON);

  draw.clear("frame");
  draw.orientedBox(origin, size, rotation({ x: 0.6, y: 0, z: 0.8 }, 37));
  const segments = segmentsOf(draw.buffers.frame);
  const lengths = segments.map(([a, b]) => distance(a, b)).sort((a, b) => a - b);
  // Rotation keeps the edge lengths: four edges of each size component.
  const expected = [2, 2, 2, 2, 4, 4, 4, 4, 6, 6, 6, 6];
  lengths.forEach((length, i) => assertAlmostEquals(length, expected[i], 1e-9));
  const halfDiagonal = Math.hypot(1, 2, 3);
  for (const p of points(segments)) assertAlmostEquals(distance(p, origin), halfDiagonal, 1e-9);
});

Deno.test("a circle lies in the plane through its center with the given normal, at its radius", () => {
  const axes: Vec3[] = [
    { x: 0, y: 1, z: 0 },
    { x: 1, y: 0, z: 0 },
    { x: 0, y: 0, z: -1 },
    { x: 0, y: 0.99, z: 0.1 }, // nearly vertical: the other helper axis
    { x: 3, y: 4, z: 12 }, // not unit length: normalized
  ];
  const center = { x: -4, y: 2, z: 7 };
  for (const axis of axes) {
    const draw = createDebugDraw({ enabled: true });
    draw.circle(center, axis, 1.5);
    const segments = segmentsOf(draw.buffers.frame);
    assertEquals(segments.length, 16);
    const n = Math.hypot(axis.x, axis.y, axis.z);
    for (const p of points(segments)) {
      assertAlmostEquals(distance(p, center), 1.5, 1e-9);
      const along = ((p.x - center.x) * axis.x + (p.y - center.y) * axis.y +
        (p.z - center.z) * axis.z) / n;
      assertAlmostEquals(along, 0, 1e-9);
    }
    // Closed and connected: each segment starts where the previous one ended.
    for (let i = 0; i < 16; i++) {
      const next = segments[(i + 1) % 16];
      assert(distance(segments[i][1], next[0]) < 1e-9, `gap after segment ${i}`);
    }
    // Evenly split: every segment is the chord of 1/16 of a turn.
    const chord = 2 * 1.5 * Math.sin(Math.PI / 16);
    for (const [a, b] of segments) assertAlmostEquals(distance(a, b), chord, 1e-9);
  }
});

Deno.test("a circle with a zero axis is drawn in the ground plane", () => {
  const draw = createDebugDraw({ enabled: true });
  draw.circle(origin, origin, 2);
  for (const p of points(segmentsOf(draw.buffers.frame))) {
    assertAlmostEquals(p.y, 0, EPSILON);
    assertAlmostEquals(Math.hypot(p.x, p.z), 2, 1e-9);
  }
});

Deno.test("every capsule point lies on its surface, and its total height includes the caps", () => {
  const center = { x: 2, y: 1, z: -3 };
  const cases = [
    { q: identity, expectedAxis: { x: 0, y: 1, z: 0 } },
    { q: rotation({ x: 0, y: 0, z: 1 }, 90), expectedAxis: { x: -1, y: 0, z: 0 } },
    { q: rotation({ x: 0.6, y: 0.8, z: 0 }, 50), expectedAxis: undefined },
  ];
  for (const { q, expectedAxis } of cases) {
    const draw = createDebugDraw({ enabled: true });
    draw.capsule(center, q, 0.3, 1.8);
    const all = points(segmentsOf(draw.buffers.frame));
    assertEquals(all.length, 68 * 2);
    // The capsule's core segment: the rotated local Y axis, 0.6 m to each side of the center.
    const axisX = 2 * (q.x * q.y - q.z * q.w);
    const axisY = 1 - 2 * (q.x * q.x + q.z * q.z);
    const axisZ = 2 * (q.y * q.z + q.x * q.w);
    const a = { x: center.x + axisX * 0.6, y: center.y + axisY * 0.6, z: center.z + axisZ * 0.6 };
    const b = { x: center.x - axisX * 0.6, y: center.y - axisY * 0.6, z: center.z - axisZ * 0.6 };
    for (const p of all) assertAlmostEquals(distanceToSegment(p, a, b), 0.3, 1e-9);
    // The farthest points are the cap tips: half the total height from the center.
    assertAlmostEquals(Math.max(...all.map((p) => distance(p, center))), 0.9, 1e-9);
    if (expectedAxis !== undefined) {
      assertAlmostEquals(axisX, expectedAxis.x, EPSILON);
      assertAlmostEquals(axisY, expectedAxis.y, EPSILON);
    }
  }
});

Deno.test("a capsule shorter than its diameter draws no straight part", () => {
  const draw = createDebugDraw({ enabled: true });
  draw.capsule(origin, identity, 0.5, 0.4);
  const segments = segmentsOf(draw.buffers.frame);
  assertEquals(segments.length, 68);
  // Segments 32..35 are the side lines: zero length without a straight part.
  for (let i = 32; i < 36; i++) assertAlmostEquals(distance(...segments[i]), 0, EPSILON);
  for (const p of points(segments)) assertAlmostEquals(distance(p, origin), 0.5, 1e-9);
});
