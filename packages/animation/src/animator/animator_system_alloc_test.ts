/**
 * PERF-05 allocation gate for `animation.animator` (M04 §17.6, D14): 600 Ticks with 20 animators
 * on blend1d + transitions + blink (graph without events: event emission is excluded like other
 * event producers). Runs only with `--v8-flags=--expose-gc,--min-semi-space-size=64`
 * (`deno task test:alloc`).
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { simulationWithAnimatedToys } from "./animator_perf_fixture.ts";

Deno.test({
  name: "animation.animator with 20 animators (blend, transitions, blink) does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const sim = simulationWithAnimatedToys(20);
    try {
      await assertNoAllocation({
        label: "step(1) with 20 animators",
        warmUp: 3_000,
        iterations: 600,
        iteration: () => sim.step(1),
      });
    } finally {
      sim.dispose();
    }
  },
});
