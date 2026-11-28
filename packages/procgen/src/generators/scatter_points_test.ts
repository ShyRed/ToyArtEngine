import { assert, assertEquals, assertNotEquals } from "@std/assert";
import type { Vec2 } from "@toyart/core";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { scatterPoints } from "./scatter_points.ts";

const registry = createGeneratorRegistry([scatterPoints as never]);

function scatter(seed: number, params: Record<string, unknown>): Vec2[] {
  return registry.run<Vec2[]>("scatterPoints", seed, params);
}

Deno.test("scatterPoints: inside the rectangle, never closer than minDistance", () => {
  for (
    const [width, depth, density, minDistance] of [[8, 6, 12, 0.15], [3, 9, 2, 0.15], [
      1,
      1,
      24,
      0.1,
    ], [20, 4, 0.5, 0.6]]
  ) {
    const points = scatter(5, { width, depth, density, minDistance });
    assert(points.length > 0);
    for (const point of points) {
      assert(Math.abs(point.x) <= width / 2 && Math.abs(point.y) <= depth / 2);
    }
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const distance = Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y);
        assert(distance >= minDistance, `points ${i} and ${j} are ${distance} m apart`);
      }
    }
  }
});

Deno.test("scatterPoints: count is density × area within 15 % (felt tuft densities 2 / 6 / 12)", () => {
  for (const density of [2, 6, 12]) {
    for (const [width, depth] of [[8, 6], [4, 4], [12, 3]]) {
      const count = scatter(11, { width, depth, density }).length;
      const expected = density * width * depth;
      assert(
        Math.abs(count - expected) <= 0.15 * expected,
        `density ${density}, ${width}×${depth}: ${count} points, expected about ${expected}`,
      );
    }
  }
});

Deno.test("scatterPoints: row-major order, deterministic per seed, empty for no area", () => {
  const points = scatter(3, { width: 4, depth: 4, density: 4, jitter: 0.5 });
  for (let i = 1; i < points.length; i++) {
    const sameRow = Math.abs(points[i].y - points[i - 1].y) < 0.5 * 0.5;
    if (sameRow) assert(points[i].x > points[i - 1].x, "columns ascend within a row");
  }
  assertEquals(points, scatter(3, { width: 4, depth: 4, density: 4, jitter: 0.5 }));
  assertNotEquals(points, scatter(4, { width: 4, depth: 4, density: 4, jitter: 0.5 }));
  assertEquals(scatter(1, { width: 0 }), []);
  assertEquals(scatter(1, { density: 0 }), []);
  // jitter 0: the cell centers
  assertEquals(scatter(1, { width: 2, depth: 1, density: 1, jitter: 0 }), [
    { x: -0.5, y: 0 },
    { x: 0.5, y: 0 },
  ]);
});
