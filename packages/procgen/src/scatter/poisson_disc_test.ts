import { assert, assertEquals } from "@std/assert";
import { SeededRandom } from "@toyart/core";
import { poissonDisc } from "./poisson_disc.ts";

Deno.test("points keep the minimum distance and stay inside the area", () => {
  const points = poissonDisc(new SeededRandom(3), { width: 10, depth: 6, minDistance: 0.5 });
  const count = points.length / 2;
  assert(count > 100, `${count} points`);
  for (let i = 0; i < count; i++) {
    assert(Math.abs(points[i * 2]) <= 5 && Math.abs(points[i * 2 + 1]) <= 3);
    for (let j = i + 1; j < count; j++) {
      const d = Math.hypot(points[i * 2] - points[j * 2], points[i * 2 + 1] - points[j * 2 + 1]);
      assert(d >= 0.5 - 1e-5, `points ${i} and ${j} are ${d} apart`);
    }
  }
});

Deno.test("the same seed gives the same points; empty areas give none", () => {
  const a = poissonDisc(new SeededRandom(9), { width: 5, depth: 5, minDistance: 0.4 });
  const b = poissonDisc(new SeededRandom(9), { width: 5, depth: 5, minDistance: 0.4 });
  assertEquals(a, b);
  assertEquals(poissonDisc(new SeededRandom(9), { width: 0, depth: 5, minDistance: 1 }).length, 0);
});
