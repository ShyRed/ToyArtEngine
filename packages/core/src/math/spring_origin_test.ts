import { assertAlmostEquals, assertEquals } from "@std/assert";
import { fromOriginRelative, toOriginRelative } from "./origin.ts";
import { springStep } from "./spring.ts";

Deno.test("springStep settles at the target (semi-implicit Euler)", () => {
  const state = { value: 0, velocity: 0 };
  const params = { stiffness: 120, damping: 20, mass: 1 };
  springStep(state, 1, params, 1 / 60);
  // velocity = 120 / 60 = 2, then value = 2 / 60.
  assertAlmostEquals(state.velocity, 2, 1e-12);
  assertAlmostEquals(state.value, 2 / 60, 1e-12);
  for (let i = 0; i < 600; i++) springStep(state, 1, params, 1 / 60);
  assertAlmostEquals(state.value, 1, 1e-6);
  assertAlmostEquals(state.velocity, 0, 1e-6);
});

Deno.test("origin conversions are exact inverses for float64 positions", () => {
  const origin = { x: 1_000_000, y: 0, z: -2_000_000 };
  const world = { x: 1_000_000.25, y: 3, z: -1_999_999.5 };
  const relative = toOriginRelative({ x: 0, y: 0, z: 0 }, world, origin);
  assertEquals(relative, { x: 0.25, y: 3, z: 0.5 });
  assertEquals(fromOriginRelative({ x: 0, y: 0, z: 0 }, relative, origin), world);
});
