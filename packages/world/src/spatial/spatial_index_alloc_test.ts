/**
 * PERF-05 gate for the spatial index (`deno task test:alloc`, M10 contract §7.2): `step(1)` with
 * 200 indexed Entities moving inside their cells, and some crossing between two cells (and Chunks)
 * back and forth, allocates nothing in the steady state. Runs only with
 * `--v8-flags=--expose-gc,--min-semi-space-size=64`; ignored under plain `deno test`.
 *
 * @module
 */

import { createSimulation, defineComponent, definePlugin, defineSystem } from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { createAssetsPlugin } from "@toyart/assets";
import { createWorldPlugin } from "../world_plugin.ts";

const Networked = defineComponent("networked", { doc: "Test stand-in.", fields: {} });
const NetEntity = defineComponent("netEntity", { doc: "Test stand-in.", fields: {} });

/** Moves every indexed Entity a little each Tick; every tenth one crosses x = 64 and back. */
const moveSystem = defineSystem({
  phase: "tick",
  doc: "Test mover.",
  queries: { movers: { with: ["transform"] } },
  run(_world, ctx) {
    const phase = ctx.time.tick % 2 === 0 ? 1 : -1;
    const movers = ctx.queries.movers.entities;
    for (let i = 0; i < movers.length; i++) {
      const position = movers[i].transform.position;
      position.x += i % 10 === 0 ? phase * 2 : phase * 0.01;
    }
  },
});

Deno.test({
  name: "world.spatialIndex allocates nothing in the steady state",
  ignore: !canMeasureAllocation,
  async fn() {
    const simulation = createSimulation({
      plugins: [
        createAssetsPlugin({
          manifest: { type: "assetManifest", formatVersion: 1, importer: 1, assets: {} } as never,
          source: { description: "none", fetch: () => Promise.reject(new Error("no files")) },
        }),
        createWorldPlugin(),
        definePlugin({
          name: "spatialAllocTest",
          components: [Networked, NetEntity],
          systems: { move: moveSystem },
        }),
      ],
    });
    await simulation.load();
    try {
      for (let i = 0; i < 200; i++) {
        simulation.world.spawn(
          {
            transform: { position: { x: i % 10 === 0 ? 63 : (i % 50) * 3, y: 0, z: i } },
            ...(i % 2 === 0 ? { networked: {} } : { netEntity: {} }),
          } as never,
        );
      }
      await assertNoAllocation({
        label: "step(1) with 200 indexed Entities",
        warmUp: 2_000,
        iterations: 1_000,
        iteration: () => simulation.step(1),
      });
      if (simulation.world.resource("spatialIndex").size !== 200) {
        throw new Error("not every Entity is indexed");
      }
    } finally {
      simulation.dispose();
    }
  },
});
