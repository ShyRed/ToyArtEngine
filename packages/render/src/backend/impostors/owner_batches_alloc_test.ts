/**
 * PERF-05 allocation gate for the Owner Batches (M23 I4, §4.2): with a steady set of owners, the
 * per-Frame state writes (`setOwnerState` over a fade ramp, hiding included), `flush` and the
 * generated content's `sync` (which places the batches and checks moves and hiding) allocate
 * nothing. Runs only under `deno task test:alloc` (`--expose-gc`).
 *
 * @module
 */

import { assert } from "@std/assert";
import type { EntityId } from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { generatedBench } from "../generated/generated_test_kit.ts";

/** Long enough for the optimizing tier (the mid tier boxes some doubles). */
const WARM_UP = 20_000;

Deno.test({
  name: "OwnerBatches.setOwnerState and flush (fade ramp, hide) do not allocate per Frame",
  ignore: !canMeasureAllocation,
  async fn() {
    const bench = generatedBench("high");
    const world = bench.sim.world;
    const ids: EntityId[] = [];
    for (let i = 0; i < 24; i++) {
      const entity = world.spawn({
        transform: { position: { x: i * 5, y: 0, z: (i & 3) * 5 } },
        recipe: { recipe: i % 2 === 0 ? "tree.layered-oak" : "bush.clump", seed: 1 + (i & 1) },
      });
      ids.push(entity.id);
    }
    await bench.settle();
    const owners = bench.content.drawables.owners;
    assert(ids.every((id) => owners.has(id)), "every owner has instances");
    // Fades as stored doubles (the renderer computes them per owner the same way).
    const fades = new Float64Array(64);
    for (let i = 0; i < fades.length; i++) fades[i] = i / (fades.length - 1);
    const origin = { x: 0, y: 0, z: 0 };
    let step = 0;
    await assertNoAllocation({
      label: "OwnerBatches.setOwnerState + flush + sync",
      warmUp: WARM_UP,
      iterations: 2_000,
      iteration: () => {
        step = (step + 1) & 63;
        for (let i = 0; i < ids.length; i++) {
          const fade = fades[(step + i) & 63];
          owners.setOwnerState(ids[i], fade, fade >= 1);
        }
        owners.flush();
        bench.content.sync(origin);
      },
    });
    bench.content.dispose();
  },
});
