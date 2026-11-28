/**
 * PERF-05 bench (report only, `deno task bench`): `style.evaluate` with 8 fading layers, 4 Style
 * Zones, a running transition and a moving anchor (M03 contract §16.5 budget: <= 0.05 ms/Tick).
 *
 * @module
 */

import { styleEvaluateFixture } from "./style_evaluate_fixture.ts";

const fixture = styleEvaluateFixture();
for (let i = 0; i < 1_000; i++) fixture.step(); // steady state: every layer and zone exists

Deno.bench({
  name: "step(1) with style.evaluate: 8 layers, 4 zones, a transition, a moving anchor",
  fn() {
    fixture.step();
  },
});
