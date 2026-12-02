/**
 * PERF-05 allocation gate for `engine.kitColliders` (M11 contract §12.4): a 20 x 20 floor Kit Grid
 * plus a stone wall ring, generation code loaded, colliders built; steady Frames (nothing changed)
 * must not allocate. Runs only with `--v8-flags=--expose-gc,--min-semi-space-size=64`
 * (`deno task test:alloc`).
 *
 * The gate runs a fresh `engine.kitColliders` definition by hand (its query result and Logger
 * stubbed), so the rest of the Frame (render, UI, settings) is not measured; its colliders are
 * built by the first runs, so the measured runs are steady Frames.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { Logger } from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { createGame } from "../../mod.ts";
import { createGenerationSystems } from "./generation_wiring.ts";
import { KIT_GRID_COLLIDER_NAME } from "./kit_grid_colliders.ts";

const SIDE = 20;

Deno.test({
  name: "engine.kitColliders on a steady 20 x 20 Kit Grid plus walls does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const game = createGame({ headless: true, perspective: "full3d" });
    await game.start();
    try {
      const floorCells = [];
      const wallCells = [];
      for (let z = 0; z < SIDE; z++) {
        for (let x = 0; x < SIDE; x++) {
          floorCells.push({ x, y: 0, z, piece: "auto" as const, rotation: 0 });
          if (x === 0 || z === 0 || x === SIDE - 1 || z === SIDE - 1) {
            wallCells.push({ x, y: 0, z, piece: "auto" as const, rotation: 0 });
          }
        }
      }
      const floor = game.world.spawn({
        transform: {},
        kitGrid: { kit: "kit.wood-floor", cells: floorCells },
      });
      const walls = game.world.spawn({
        transform: { position: { x: 0.5, y: 0, z: 0.5 } },
        kitGrid: { kit: "kit.stone-wall", cells: wallCells },
      });
      const log: Logger = {
        category: "engine",
        enabled: () => false,
        debug() {},
        info() {},
        warn(error) {
          throw new Error(`unexpected warning: ${String(error)}`);
        },
        error(error) {
          throw new Error(`unexpected error: ${String(error)}`);
        },
      };
      const context = { queries: { grids: { entities: [floor, walls] } }, log };
      const system = createGenerationSystems().kitColliders;
      const frame = () => system.run(game.world, context as never);
      const colliders = () =>
        game.world.entities.filter((e) => e.name?.value === KIT_GRID_COLLIDER_NAME);
      for (let i = 0; i < 5; i++) frame();
      const built = colliders();
      assertEquals(built.length > 0, true, "the grids have colliders");

      await assertNoAllocation({
        label: "engine.kitColliders on unchanged grids",
        warmUp: 2_000,
        iteration: frame,
      });
      assertEquals(colliders(), built, "a steady Frame never rebuilds");
    } finally {
      game.stop();
    }
  },
});
