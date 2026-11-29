/**
 * PERF-05 gate for the Stable ID index (`deno task test:alloc`, M04 §17.6, D14): 100 000
 * `stableIds.get` calls (hits and misses) allocate nothing. Runs only with
 * `--v8-flags=--expose-gc,--min-semi-space-size=64`; ignored under plain `deno test`.
 *
 * @module
 */

import { createSimulation } from "../loop/simulation.ts";
import { assertNoAllocation, canMeasureAllocation } from "../testing/allocation_gate.ts";

Deno.test({
  name: "stableIds.get allocates nothing (100 000 lookups per iteration window)",
  ignore: !canMeasureAllocation,
  async fn() {
    const simulation = createSimulation();
    try {
      const keys: string[] = [];
      for (let i = 0; i < 200; i++) {
        const uid = `crate-${i}/lid`;
        simulation.world.spawn({ uid: { value: uid } });
        keys.push(uid, `missing-${i}`);
      }
      const ids = simulation.world.resource("stableIds");
      let found = 0;
      await assertNoAllocation({
        label: "100 stableIds.get calls (50 hits, 50 misses)",
        warmUp: 2_000,
        iterations: 1_000,
        iteration: () => {
          for (let i = 0; i < 100; i++) {
            if (ids.get(keys[i]) !== undefined) found++;
          }
        },
      });
      if (found === 0) throw new Error("no lookup hit");
    } finally {
      simulation.dispose();
    }
  },
});
