import { assert, assertAlmostEquals, assertEquals, assertNotEquals } from "@std/assert";
import type { Vec2 } from "@toyart/core";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { cutoutOutline } from "./cutout_outline.ts";

const KINDS = ["hill", "cloud", "bush", "star", "rect"] as const;
const registry = createGeneratorRegistry([cutoutOutline as never]);

function outline(seed: number, params: Record<string, unknown>): Vec2[] {
  return registry.run<Vec2[]>("cutoutOutline", seed, params);
}

/** Twice the signed area (positive = counter-clockwise). */
function signedArea2(points: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum;
}

function cross(o: Vec2, a: Vec2, b: Vec2): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** True when segments ab and cd intersect, touching included. */
function segmentsTouch(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  const onSegment = (p: Vec2, q: Vec2, r: Vec2) =>
    Math.abs(cross(p, q, r)) < 1e-12 && Math.min(p.x, q.x) <= r.x && r.x <= Math.max(p.x, q.x) &&
    Math.min(p.y, q.y) <= r.y && r.y <= Math.max(p.y, q.y);
  return onSegment(c, d, a) || onSegment(c, d, b) || onSegment(a, b, c) || onSegment(a, b, d);
}

/** Simple: no two non-adjacent edges touch and no vertex repeats. */
function isSimple(points: readonly Vec2[]): boolean {
  const n = points.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const adjacent = j === i + 1 || (i === 0 && j === n - 1);
      if (adjacent) continue;
      if (segmentsTouch(points[i], points[(i + 1) % n], points[j], points[(j + 1) % n])) {
        return false;
      }
    }
  }
  return true;
}

Deno.test("cutoutOutline: every kind is a simple CCW polygon within its box, pivot bottom-center", () => {
  for (const kind of KINDS) {
    for (let seed = 1; seed <= 40; seed++) {
      for (const points of [8, 9, 10, 24, 64]) {
        const width = 1 + (seed % 7);
        const height = 0.5 + (seed % 5);
        const shape = outline(seed, { kind, width, height, points, jitter: 0.3 });
        const label = `${kind} seed ${seed} points ${points}`;
        assert(shape.length >= 3 && shape.length <= points, `${label}: ${shape.length} vertices`);
        assert(signedArea2(shape) > 0, `${label}: counter-clockwise with positive area`);
        assert(isSimple(shape), `${label}: simple`);
        const ys = shape.map((p) => p.y);
        const xs = shape.map((p) => p.x);
        assertEquals(Math.min(...ys), 0, `${label}: lowest y`);
        assert(Math.max(...ys) <= height + 1e-9, `${label}: height`);
        assertAlmostEquals(Math.max(...ys), height, 1e-9, `${label}: reaches the height`);
        assert(Math.min(...xs) >= -width / 2 - 1e-9 && Math.max(...xs) <= width / 2 + 1e-9);
      }
    }
  }
});

Deno.test("cutoutOutline: deterministic per seed, different across seeds", () => {
  for (const kind of ["hill", "cloud", "bush", "star"] as const) {
    assertEquals(outline(7, { kind }), outline(7, { kind }));
    assertNotEquals(outline(7, { kind }), outline(8, { kind }));
  }
  // rect ignores the seed (no jitter): a rounded rectangle, corner radius 8 % of the smaller side.
  const rect = outline(1, { kind: "rect", width: 4, height: 2 });
  assertEquals(rect, outline(99, { kind: "rect", width: 4, height: 2 }));
  assertEquals(rect.length, 24);
  assertAlmostEquals(rect[0].x, 2 - 0.16, 1e-9);
  assertAlmostEquals(rect[0].y, 0, 1e-9);
});

Deno.test("cutoutOutline: the star rests on two tips; hills are half-ellipses", () => {
  const starShape = outline(3, { kind: "star", jitter: 0, width: 2, height: 2 });
  assertEquals(starShape.length, 10);
  assertEquals(starShape.filter((p) => Math.abs(p.y) < 1e-9).length, 2);
  const hillShape = outline(3, { kind: "hill", jitter: 0, width: 4, height: 1, points: 25 });
  for (const point of hillShape) {
    assertAlmostEquals((point.x / 2) ** 2 + point.y ** 2, 1, 1e-9);
  }
});
