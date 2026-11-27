/**
 * PERF-05 allocation and heap-growth gate for declared queries (`deno task test:alloc`, §14.3).
 * Runs only with `--v8-flags=--expose-gc,--min-semi-space-size=64`; ignored under plain `deno test`.
 *
 * Exit criterion: a 10,000-Entity declared query shows no heap growth over 1,000 iterations of
 * `simulation.step(1)` with no structural changes.
 *
 * @module
 */

import { createSimulation, type Simulation } from "../loop/simulation.ts";
import { definePlugin } from "../schedule/plugin.ts";
import { defineSystem } from "../schedule/system.ts";
import { assertNoAllocation, canMeasureAllocation } from "../testing/allocation_gate.ts";
import { TestMover } from "./test_world.ts";

const ENTITY_COUNT = 10_000;
/**
 * Steps before the first measurement. 1,000 instead of the §14.3 minimum of 200: after 200 steps V8
 * is still tiering up the loop and World plumbing (§14.3 note, stream B). The gate also leaves
 * compiler output out of the measurement (allocation_gate.ts), so a late tier-up does not count.
 */
const WARM_UP_STEPS = 1_000;

/** Index loop over the declared query (one function per loop style keeps V8 optimizing both). */
const moveWithIndexLoop = defineSystem({
  queries: { movers: { with: ["transform", "ecsTestMover"] } },
  run(_world, ctx) {
    const entities = ctx.queries.movers.entities;
    for (let i = 0; i < entities.length; i++) {
      const entity = entities[i];
      entity.transform.position.x += entity.ecsTestMover.speed * ctx.dt;
    }
  },
});

/** `for...of` over the declared query. */
const moveWithForOf = defineSystem({
  queries: { movers: { with: ["transform", "ecsTestMover"] } },
  run(_world, ctx) {
    for (const entity of ctx.queries.movers) {
      entity.transform.position.x += entity.ecsTestMover.speed * ctx.dt;
    }
  },
});

/** A Simulation with 10,000 movers and one System iterating them with the given loop style. */
function createScenario(loop: "index" | "forOf"): Simulation {
  const plugin = definePlugin({
    name: "allocGate",
    components: [TestMover],
    systems: { move: loop === "index" ? moveWithIndexLoop : moveWithForOf },
  });
  const simulation = createSimulation({ plugins: [plugin] });
  for (let i = 0; i < ENTITY_COUNT; i++) {
    simulation.world.spawn({ transform: { position: { x: i } }, ecsTestMover: { speed: 1 } });
  }
  return simulation;
}

for (const loop of ["index", "forOf"] as const) {
  Deno.test({
    name: `a 10,000-Entity declared query does not allocate in simulation.step(1) (${loop} loop)`,
    ignore: !canMeasureAllocation,
    async fn() {
      const simulation = createScenario(loop);
      try {
        await assertNoAllocation({
          label: `step(1) with a 10,000-Entity ${loop} loop`,
          warmUp: WARM_UP_STEPS,
          iteration: () => simulation.step(1),
        });
      } finally {
        simulation.dispose();
      }
    },
  });
}
