/**
 * The generated vertex stage (§11.3): the CPU references of sway and fade, the tuned wind, and
 * the TSL stage built from the shared `toyart_tickTime` (no GPU: node objects only).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { three } from "../particles/renderable_test_kit.ts";
import {
  createGeneratedVertexStage,
  distanceFade,
  generatedSway,
  NO_FADE_PHASE,
  WIND_DEFAULTS,
} from "./generated_vertex.ts";
import { withExtras } from "../particles/three_extras.ts";

Deno.test("generated sway: 0.06 m × sway weight, period 3.5 s, phase shifts by whole cycles", () => {
  assertEquals(WIND_DEFAULTS.strength, 0.06);
  assertEquals(WIND_DEFAULTS.periodS, 3.5);
  assertEquals([WIND_DEFAULTS.direction.x, WIND_DEFAULTS.direction.y], [0.8, 0.6]);
  assertAlmostEquals(generatedSway(3.5 / 4, 0, 1), 0.06, 1e-12, "a quarter period: full offset");
  assertAlmostEquals(generatedSway(3.5 / 4, 0, 0.5), 0.03, 1e-12);
  assertEquals(generatedSway(1.2, 0.3, 0), 0, "rigid vertices never move");
  assertAlmostEquals(generatedSway(1.2, 0.25, 1), generatedSway(1.2 + 3.5 / 4, 0, 1), 1e-12);
  assertAlmostEquals(generatedSway(0.7, 0, 1), generatedSway(0.7 + 3.5, 0, 1), 1e-12);
});

Deno.test("distance fade: 1 until 0.8 × cull, 0 at cull; Kit Grid phase never fades", () => {
  assertEquals(distanceFade(10, 60), 1);
  assertEquals(distanceFade(48, 60), 1);
  assertAlmostEquals(distanceFade(54, 60), 0.5, 1e-12);
  assertEquals(distanceFade(60, 60), 0);
  assertEquals(distanceFade(80, 60), 0);
  assertEquals(distanceFade(80, 60, NO_FADE_PHASE), 1);
});

Deno.test("generated stage: builds a position node for both variants; cull sets the fade", () => {
  const generated = createGeneratedVertexStage(three);
  const tickTime = withExtras(three).TSL.uniform(0);
  assert(generated.stage({ tickTime, instanced: false }).positionNode !== undefined);
  assert(generated.stage({ tickTime, instanced: true }).positionNode !== undefined);
  generated.setCullDistance(36);
  assertEquals(generated.uniforms.fadeEnd.value, 36);
  assertAlmostEquals(generated.uniforms.fadeStart.value, 28.8, 1e-12);
});
