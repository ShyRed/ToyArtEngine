/**
 * PERF-05 gate for the Simulation profiler (DEV-10; M18 contract §5.1, I2): a profiled Frame with
 * Tick and Frame Systems allocates nothing (the rings are preallocated), and so does an unprofiled
 * one. Runs only with `--v8-flags=--expose-gc,--min-semi-space-size=64`; ignored under plain
 * `deno test`.
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "../testing/allocation_gate.ts";
import { createSimulation } from "../loop/simulation.ts";
import { definePlugin } from "../schedule/plugin.ts";
import { defineSystem } from "../schedule/system.ts";

const counter = new Float64Array(1);

function profiledSimulation(profile: boolean) {
  return createSimulation({
    profile,
    plugins: [
      definePlugin({
        name: "work",
        systems: {
          tick: defineSystem({ phase: "tick", run: () => void (counter[0] += 1) }),
          render: defineSystem({ phase: "render", run: () => void (counter[0] += 0.5) }),
        },
      }),
    ],
  });
}

Deno.test({
  name: "a profiled Frame allocates nothing",
  ignore: !canMeasureAllocation,
  async fn() {
    const simulation = profiledSimulation(true);
    await assertNoAllocation({
      label: "simulation.advance with profiling on (2 Ticks per Frame)",
      warmUp: 20_000,
      iteration: () => {
        simulation.advance(1 / 30);
      },
    });
  },
});

Deno.test({
  name: "an unprofiled Frame allocates nothing",
  ignore: !canMeasureAllocation,
  async fn() {
    const simulation = profiledSimulation(false);
    await assertNoAllocation({
      label: "simulation.advance with profiling off",
      warmUp: 20_000,
      iteration: () => {
        simulation.advance(1 / 30);
      },
    });
  },
});
