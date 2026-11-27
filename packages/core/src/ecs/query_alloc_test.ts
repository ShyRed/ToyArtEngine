/**
 * PERF-05 allocation and heap-growth gate for declared queries (`deno task test:alloc`, §14.3).
 * Runs only with `--v8-flags=--expose-gc,--min-semi-space-size=64`; ignored under plain `deno test`.
 *
 * Exit criterion: a 10,000-Entity declared query shows no heap growth over 1,000 iterations of
 * `simulation.step(1)` with no structural changes.
 *
 * @module
 */

import { assert } from "@std/assert";
import { createSimulation, type Simulation } from "../loop/simulation.ts";
import { definePlugin } from "../schedule/plugin.ts";
import { defineSystem } from "../schedule/system.ts";
import { TestMover } from "./test_world.ts";

declare const gc: (() => void) | undefined;

const ENTITY_COUNT = 10_000;
const WARM_UP_ITERATIONS = 200;
const MEASURED_ITERATIONS = 1_000;
/** Allowed heapUsed growth over the measured iterations, without a GC in between. */
const ALLOCATION_LIMIT_BYTES = 8 * 1024;
/** Allowed heapUsed growth after a full GC: the "no heap growth" exit criterion. */
const RETAINED_LIMIT_BYTES = 64 * 1024;
const hasGc = typeof gc === "function";
/** Size and length of the throwaway run that gets the shared loop code optimized first. */
const JIT_WARM_UP_ENTITIES = 1_000;
const JIT_WARM_UP_STEPS = 3_000;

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
function createScenario(loop: "index" | "forOf", entityCount = ENTITY_COUNT): Simulation {
  const plugin = definePlugin({
    name: "allocGate",
    components: [TestMover],
    systems: { move: loop === "index" ? moveWithIndexLoop : moveWithForOf },
  });
  const simulation = createSimulation({ plugins: [plugin] });
  for (let i = 0; i < entityCount; i++) {
    simulation.world.spawn({ transform: { position: { x: i } }, ecsTestMover: { speed: 1 } });
  }
  return simulation;
}

/**
 * Run the scenario's code on a small throwaway Simulation until V8 has optimized it. Compiled code
 * lives on the JS heap, so a first-in-process measurement would otherwise count one-time JIT output
 * as per-step allocation. The measured scenario still gets the §14.3 warm-up of 200 iterations.
 */
function warmUpJit(loop: "index" | "forOf"): void {
  const simulation = createScenario(loop, JIT_WARM_UP_ENTITIES);
  for (let i = 0; i < JIT_WARM_UP_STEPS; i++) simulation.step(1);
  simulation.dispose();
}

/** The §14.3 procedure: warm up, measure allocation without GC, then retained growth after GC. */
function measure(simulation: Simulation): { allocated: number; retained: number } {
  const collect = gc as () => void;
  for (let i = 0; i < WARM_UP_ITERATIONS; i++) simulation.step(1);
  collect();
  const h0 = Deno.memoryUsage().heapUsed;
  for (let i = 0; i < MEASURED_ITERATIONS; i++) simulation.step(1);
  const h1 = Deno.memoryUsage().heapUsed;
  collect();
  const h2 = Deno.memoryUsage().heapUsed;
  return { allocated: h1 - h0, retained: h2 - h0 };
}

for (const loop of ["index", "forOf"] as const) {
  Deno.test({
    name: `a 10,000-Entity declared query does not allocate in simulation.step(1) (${loop} loop)`,
    ignore: !hasGc,
    fn() {
      warmUpJit(loop);
      const simulation = createScenario(loop);
      const { allocated, retained } = measure(simulation);
      simulation.dispose();
      assert(
        allocated < ALLOCATION_LIMIT_BYTES,
        `allocated ${allocated} bytes over ${MEASURED_ITERATIONS} steps (limit ${ALLOCATION_LIMIT_BYTES})`,
      );
      assert(
        retained < RETAINED_LIMIT_BYTES,
        `heap grew by ${retained} bytes after GC (limit ${RETAINED_LIMIT_BYTES})`,
      );
    },
  });
}
