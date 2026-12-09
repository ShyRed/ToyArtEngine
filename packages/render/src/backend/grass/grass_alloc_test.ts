/**
 * PERF-05 allocation gates for the Grass Field Frame work (M21 contract I7, §12.2): tile planning,
 * the Grass Bender upload and the sources' update (an authored field refreshing a row of ground
 * heights through physics) allocate nothing per Frame. Runs only under
 * `deno test --v8-flags=--expose-gc` (`deno task test:alloc`).
 *
 * @module
 */

import { createSimulation } from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { createStylePlugin } from "@toyart/style";
import { decodeGrassDensity } from "@toyart/procgen";
import { qualitySettings } from "../../quality.ts";
import { createRenderPlugin } from "../../render_plugin.ts";
import type { CameraPhysics } from "../../render_plugin.ts";
import { GrassBenders } from "./grass_benders.ts";
import { GrassFieldSources } from "./grass_field_sources.ts";
import { grassFieldTiles, GrassTilePlan, planGrassTiles } from "./grass_tiles.ts";

/** Long enough for the optimizing tier (the mid tier boxes some doubles). */
const WARM_UP = 20_000;

Deno.test({
  name: "planGrassTiles does not allocate per Frame",
  ignore: !canMeasureAllocation,
  async fn() {
    const size = { x: 96, y: 96 };
    const decoded = decodeGrassDensity({ size, density: { cellM: 0.5, data: "" } });
    if (!decoded.ok) throw new Error("decode");
    const fields = [grassFieldTiles(decoded.grid, 0, 0, size, 400)];
    const plan = new GrassTilePlan(512);
    const quality = qualitySettings("high");
    // Integer view steps: a fractional write would box a double in the harness, not the planner.
    const view = { x: 0, z: 0 };
    let step = 0;
    await assertNoAllocation({
      label: "planGrassTiles",
      warmUp: WARM_UP,
      iterations: 2_000,
      iteration: () => {
        step = (step + 1) & 63;
        view.x = step - 32;
        view.z = 16 - (step >> 1);
        planGrassTiles(fields, view, quality, plan);
      },
    });
  },
});

Deno.test({
  name: "GrassBenders.update does not allocate per Frame",
  ignore: !canMeasureAllocation,
  async fn() {
    const simulation = createSimulation({
      plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "headless" })],
    });
    const world = simulation.world;
    const benders = new GrassBenders(world);
    benders.start();
    for (let i = 0; i < 40; i++) {
      world.spawn({
        transform: { position: { x: i, y: 0, z: i & 3 } },
        grassBender: { radius: 0.5, strength: 1 },
      });
    }
    const view = { x: 0, y: 0, z: 0 };
    const origin = { x: 0, y: 0, z: 0 };
    let step = 0;
    await assertNoAllocation({
      label: "GrassBenders.update",
      warmUp: WARM_UP,
      iterations: 2_000,
      iteration: () => {
        step = (step + 1) & 31;
        view.x = step;
        benders.update(view, origin);
      },
    });
  },
});

Deno.test({
  name:
    "GrassFieldSources.update (an authored field refreshing heights) does not allocate per Frame",
  ignore: !canMeasureAllocation,
  async fn() {
    const simulation = createSimulation({
      plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "headless" })],
    });
    const world = simulation.world;
    // Integer ground heights: a fractional result would box a double in the stub, not the field.
    const physics = { groundBelow: (origin: { x: number }) => origin.x > 0 ? 1 : 0 };
    const sources = new GrassFieldSources(world, physics as unknown as CameraPhysics);
    sources.start();
    world.spawn({
      transform: { position: { x: 0, y: 0, z: 0 } },
      grassField: { size: { x: 16, y: 16 } },
    });
    world.flush();
    sources.update(); // builds the source
    await assertNoAllocation({
      label: "GrassFieldSources.update",
      warmUp: WARM_UP,
      iterations: 2_000,
      iteration: () => sources.update(),
    });
  },
});
