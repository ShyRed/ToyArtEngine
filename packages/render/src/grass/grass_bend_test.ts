import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { GRASS_MAX_BEND, grassBendOffset } from "./grass_bend.ts";

const root = { x: 1, y: 0, z: 0 };

Deno.test("grassBendOffset: pushes away from the bender by strength × (1 − d/r)²", () => {
  const out = grassBendOffset(root, [0, 0, 0, 2, 1], 1, { x: 0, z: 0 });
  assertAlmostEquals(out.x, 0.25, 1e-9);
  assertEquals(out.z, 0);
});

Deno.test("grassBendOffset: nothing outside the radius or with count 0", () => {
  assertEquals(grassBendOffset(root, [0, 0, 0, 0.5, 1], 1, { x: 9, z: 9 }), { x: 0, z: 0 });
  assertEquals(grassBendOffset(root, [0, 0, 0, 2, 1], 0, { x: 9, z: 9 }), { x: 0, z: 0 });
});

Deno.test("grassBendOffset: capped at 70 % of the blade height", () => {
  const benders = [0.99, 0, 0, 2, 1, 0.99, 0, 0.01, 2, 1];
  const out = grassBendOffset(root, benders, 2, { x: 0, z: 0 });
  assert(Math.hypot(out.x, out.z) <= GRASS_MAX_BEND + 1e-9);
  assert(out.x > 0.6);
});
