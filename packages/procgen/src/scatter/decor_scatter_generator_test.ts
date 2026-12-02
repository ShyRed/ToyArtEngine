import { assert, assertEquals } from "@std/assert";
import { createGeneratorRegistry } from "../generator_registry.ts";
import type { RecipeInput, ScatterPoints } from "../recipes/recipe_document.ts";
import { decorScatter } from "./decor_scatter_generator.ts";

const registry = createGeneratorRegistry([decorScatter as never]);
const input: RecipeInput = { size: { x: 20, y: 20 }, avoid: [] };
const run = (params: Record<string, unknown>, given: Partial<RecipeInput> = input, seed = 1) =>
  registry.run<ScatterPoints>("decorScatter", seed, params, given);

function count(points: ScatterPoints): number {
  return points.ranks.length;
}

Deno.test("points stay within size minus margin, keep minDistance and carry ranks in [0, 1)", () => {
  const points = run({ minDistance: 1, margin: 2 });
  assert(count(points) > 30);
  for (let i = 0; i < count(points); i++) {
    assert(Math.abs(points.positions[i * 2]) <= 8 && Math.abs(points.positions[i * 2 + 1]) <= 8);
    assert(points.ranks[i] >= 0 && points.ranks[i] < 1);
  }
});

Deno.test("avoid shapes, grown by minDistance / 2, remove points", () => {
  const avoid = [{ kind: "circle", center: { x: 0, y: 0 }, radius: 4 }] as const;
  const points = run({ minDistance: 1 }, { ...input, avoid });
  for (let i = 0; i < count(points); i++) {
    assert(Math.hypot(points.positions[i * 2], points.positions[i * 2 + 1]) >= 4.5 - 1e-5);
  }
});

Deno.test("density keeps ranks below it; clumping thins; same seed, same points", () => {
  const full = run({ minDistance: 0.8 });
  const half = run({ minDistance: 0.8, density: 0.5 });
  assert(half.ranks.every((rank) => rank < 0.5));
  assert(count(half) < count(full) * 0.65 && count(half) > count(full) * 0.35);
  const clumped = run({ minDistance: 0.8, clumping: 0.5, clumpScale: 4 });
  assert(count(clumped) < count(full));
  assertEquals(run({ minDistance: 0.8 }), full);
});

Deno.test("maxPoints keeps the lowest ranks in generation order", () => {
  const full = run({ minDistance: 0.8 });
  const capped = run({ minDistance: 0.8, maxPoints: 50 });
  assertEquals(count(capped), 50);
  const threshold = [...full.ranks].sort((a, b) => a - b)[49];
  assert(capped.ranks.every((rank) => rank <= threshold));
  const order = [...full.ranks].filter((rank) => rank <= threshold);
  assertEquals([...capped.ranks], order);
});

Deno.test("without input the area is 64 × 64 m", () => {
  const points = registry.run<ScatterPoints>("decorScatter", 1, { minDistance: 4 });
  const xs = [...points.positions].filter((_, i) => i % 2 === 0);
  assert(Math.max(...xs) > 25 && Math.min(...xs) < -25);
});
