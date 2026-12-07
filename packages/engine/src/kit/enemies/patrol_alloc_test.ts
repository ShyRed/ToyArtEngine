/**
 * PERF-05 allocation gate for `kitEnemies.patrol` (M16 contract §12): 32 patrollers walking, half
 * of them turning at a patrol point each run, 8 of them chasing one of two Player Characters.
 * Runs only with `--v8-flags=--expose-gc,--min-semi-space-size=64` (`deno task test:alloc`).
 *
 * The System runs by hand with a built context (as `kit_grid_colliders_alloc_test.ts` does), so
 * only the patrol pass is measured. The Game is not started, so the physics World is not ready and
 * the ledge and wall rays are skipped (the physics package gates its own raycasts).
 *
 * @module
 */

import { assert } from "@std/assert";
import type { EntityWith } from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { kitPlugins } from "../kit_plugin.ts";
import { handContext, kitGame } from "../combat/kit_test_support.ts";
import { patrolSystem } from "./patrol_system.ts";

const PATROLLERS = 32;

Deno.test({
  name: "kitEnemies.patrol of 32 patrollers does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const game = kitGame([kitPlugins.combat({ hitStopMs: 0 }), kitPlugins.enemies()]);
    try {
      const world = game.world;
      const players = [
        world.spawn({ transform: { position: { x: 0, y: 0, z: 0 } }, playerInput: { slot: 0 } }),
        world.spawn({ transform: { position: { x: 0, y: 0, z: 40 } }, playerInput: { slot: 1 } }),
      ];
      const patrollers: EntityWith<"transform" | "characterIntent">[] = [];
      for (let i = 0; i < PATROLLERS; i++) {
        patrollers.push(world.spawn({
          transform: { position: { x: 0.5, y: 0, z: i < 8 ? 0 : 10 + i } },
          characterController: { movement: { mode: "platformer" } },
          characterState: {},
          characterIntent: {},
          patrol: { chaseRangeM: i < 8 ? 3 : 0 },
        }));
      }
      const context = handContext(game, { patrollers, players, characters: patrollers });
      let step = 0;
      const run = () => {
        // Odd patrollers stand on home + pointB every other run, so they turn there.
        const x = step++ % 2 === 0 ? 2.5 : 1.5;
        for (let i = 1; i < patrollers.length; i += 2) patrollers[i].transform.position.x = x;
        patrolSystem.run(world, context);
      };
      run();
      assert(patrollers[0].characterIntent.move.x < 0, "a chaser walks toward the Player");
      assert(patrollers[9].characterIntent.move.x !== 0, "a patroller walks");
      await assertNoAllocation({ label: "kitEnemies.patrol", warmUp: 5_000, iteration: run });
    } finally {
      game.stop();
    }
  },
});
