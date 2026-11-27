/**
 * PERF-05 allocation gate for tweens (`deno task test:alloc`, §14.3): `step(1)` with 1,000 running
 * tweens that neither start nor finish while measured. Runs only with `--v8-flags=--expose-gc`
 * (ignored under plain `deno test`).
 *
 * @module
 */

import { assert } from "@std/assert";
import { simulationWith1000Tweens } from "./tween_perf_fixture.ts";

const gc = (globalThis as { gc?: () => void }).gc;

/** Steps before the baseline (see step 1 below). */
const WARM_UP_STEPS = 1000;

Deno.test({
  name: "1,000 running tweens do not allocate in step(1) and the heap does not grow",
  ignore: typeof gc !== "function",
  fn() {
    const collect = gc!;
    const sim = simulationWith1000Tweens();
    try {
      // 1. Warm up (every tween starts here, so none starts while measured), then a baseline.
      //    1,000 instead of the contract's 200 iterations: with 1,000 tweens per step V8 is still
      //    tiering up animation.tweens and the scheduler around step 200, and the compilers'
      //    metadata lands on the JS heap during the measurement (about 12 KB; §14.3 note).
      for (let i = 0; i < WARM_UP_STEPS; i++) sim.step(1);
      collect();
      const h0 = Deno.memoryUsage().heapUsed;

      // 2. No GC in between (64 MB semi-space): the difference is what step(1) allocated.
      for (let i = 0; i < 1000; i++) sim.step(1);
      const h1 = Deno.memoryUsage().heapUsed;
      assert(h1 - h0 < 8 * 1024, `step(1) allocated ${h1 - h0} bytes over 1,000 iterations`);

      // 3. The exit criterion: no heap growth after a collection.
      collect();
      const h2 = Deno.memoryUsage().heapUsed;
      assert(h2 - h0 < 64 * 1024, `the heap grew by ${h2 - h0} bytes`);
    } finally {
      sim.dispose();
    }
  },
});
