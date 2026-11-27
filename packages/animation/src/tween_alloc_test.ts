/**
 * PERF-05 allocation gate for tweens (`deno task test:alloc`, §14.3): `step(1)` with 1,000 running
 * tweens that neither start nor finish while measured. Runs only with `--v8-flags=--expose-gc,--min-semi-space-size=64`
 * (ignored under plain `deno test`).
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { simulationWith1000Tweens } from "./tween_perf_fixture.ts";

Deno.test({
  name: "1,000 running tweens do not allocate in step(1) and the heap does not grow",
  ignore: !canMeasureAllocation,
  async fn() {
    const sim = simulationWith1000Tweens();
    try {
      // Every tween starts during the warm-up, so none starts while measured. 1,000 instead of the
      // §14.3 minimum of 200: around step 200 V8 is still tiering up animation.tweens and the
      // scheduler (§14.3 note).
      await assertNoAllocation({
        label: "step(1) with 1,000 tweens",
        warmUp: 1_000,
        iteration: () => sim.step(1),
      });
    } finally {
      sim.dispose();
    }
  },
});
