/**
 * PERF-05 allocation gate for `animation.feel` (M03 contract §16.6, U11): `step(1)` with 200
 * Entities carrying every feel Component and squash triggers each Tick. Runs only with
 * `--v8-flags=--expose-gc,--min-semi-space-size=64` (`deno task test:alloc`).
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { simulationWith200FeelToys } from "./feel_perf_fixture.ts";

Deno.test({
  name: "animation.feel with 200 feel toys and squash triggers each Tick does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const sim = simulationWith200FeelToys();
    try {
      // 5,000 warm-up steps: each squash kind and cutout action is its own layer that runs for a
      // fraction of the toys, so V8 tiers those layers up to optimized code later than the rest.
      await assertNoAllocation({
        label: "step(1) with 200 feel toys",
        warmUp: 5_000,
        iteration: () => sim.step(1),
      });
    } finally {
      sim.dispose();
    }
  },
});
