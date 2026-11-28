/**
 * PERF-05 allocation gate for `style.evaluate` (M03 contract §16.6, invariant U11): 8 pushed
 * layers (fading), 4 Style Zones, a running base transition and an anchor moving through the zones
 * allocate nothing per Tick after warm-up. Runs only under `deno task test:alloc` (`--expose-gc`).
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { styleEvaluateFixture } from "./style_evaluate_fixture.ts";

Deno.test({
  name: "style.evaluate with 8 layers, 4 zones, a transition and a moving anchor does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const fixture = styleEvaluateFixture();
    try {
      await assertNoAllocation({
        label: "step(1) with 8 layers, 4 zones and a transition",
        // 20,000 (about 0.2 s): a Tick calls the ease curve only ~13 times, so V8 optimizes core's
        // easeCurveIO much later than in the tween gate; before that its doubles are boxed.
        warmUp: 20_000,
        iteration: fixture.step,
      });
    } finally {
      fixture.simulation.dispose();
    }
  },
});
