/**
 * PERF-05 gate for hashWorld (M02 contract §15.4 item 3, in `deno task test:alloc`): hashing 1,000
 * Entities allocates nothing after the first call. Runs only with
 * `--v8-flags=--expose-gc,--min-semi-space-size=64`; ignored under plain `deno test`.
 *
 * The Entities carry every §3.5 field kind (`hash_world_fixture.ts`), including an open `record`
 * (enumerated each call), lists, optionals and variants, plus the built-in `transform` and `name`.
 *
 * Scope (§3.5 implementation note): the gate measures hashWorld's own work. V8 itself allocates a
 * 16-byte heap number when a float64 is read **by key** from a small object that stores it with
 * V8's double field representation (a variant case field such as `radius: 0.4`, a two-field
 * Component of fractional numbers); no allocation-free JS read exists for that without generated
 * code, which the Content Security Policy rules out. The fixture therefore keeps its fractional
 * values in vector and quaternion fields (read by name: `v.x`), in the large dictionary-mode
 * `hashTestEveryKind` object and in lists, which V8 reads without boxing.
 *
 * @module
 */

import { assert } from "@std/assert";
import { createSimulation } from "../loop/simulation.ts";
import { assertNoAllocation, canMeasureAllocation } from "../testing/allocation_gate.ts";
import type { EntityId } from "./entity.ts";
import { hashWorld } from "./hash_world.ts";
import { everyKindSample, hashTestPlugin } from "./hash_world_fixture.ts";

const ENTITY_COUNT = 1_000;
const WARM_UP_CALLS = 1_000;
const ITERATIONS = 1_000;
/** hashWorld calls per gate iteration (one without and one with options). */
const CALLS_PER_ITERATION = 2;
/**
 * The returned hash is a uint32: above 2^30 it is not a small integer, so V8 returns it as a
 * 16-byte heap number. That is the result itself, not work of the encoder, so the gate allows it on
 * top of the usual 8 KiB. Any per-Entity allocation (989 per call) still exceeds the limit by a
 * factor of several hundred.
 */
const RESULT_BYTES_PER_CALL = 16;
const ALLOCATION_LIMIT_BYTES = 8 * 1024 + ITERATIONS * CALLS_PER_ITERATION * RESULT_BYTES_PER_CALL;

Deno.test({
  name: "hashWorld on 1,000 Entities allocates nothing after the first call",
  ignore: !canMeasureAllocation,
  async fn() {
    const simulation = createSimulation({ plugins: [hashTestPlugin] });
    try {
      const world = simulation.world;
      for (let i = 0; i < ENTITY_COUNT; i++) {
        const sample = everyKindSample();
        sample.number = i * 0.25;
        sample.items = [i, i + 1];
        if (i % 2 === 0) delete sample.note;
        sample.shape = { kind: "box", size: { x: i * 0.5, y: 1, z: 1.25 } };
        world.spawn({
          transform: { position: { x: i, y: 0, z: -i } },
          name: { value: `toy${i}` },
          hashTestEveryKind: sample,
          hashTestCounter: { count: i },
        });
      }
      // Despawns leave world.entities out of id order, so the gate also covers the sort.
      for (let id = 1; id <= ENTITY_COUNT; id += 97) world.despawn(world.get(id as EntityId)!);
      assert(world.entities.some((entity, i, all) => i > 0 && all[i - 1].id > entity.id));

      const options = { exclude: ["transform" as const] };
      let sink = 0;
      await assertNoAllocation({
        label: `hashWorld with ${world.size} Entities`,
        warmUp: WARM_UP_CALLS,
        iterations: ITERATIONS,
        allocationLimitBytes: ALLOCATION_LIMIT_BYTES,
        iteration: () => {
          sink ^= hashWorld(world);
          sink ^= hashWorld(world, options);
        },
      });
      assert(Number.isInteger(sink));
    } finally {
      simulation.dispose();
    }
  },
});
