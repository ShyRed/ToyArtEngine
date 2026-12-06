/**
 * PERF-05 allocation gate for `kitPickups.magnet` (M16 contract §5): 64 collectibles, half of them
 * inside the magnet radius of one of two Player Characters and pulled every run (their positions
 * are reset each run, so the pull never settles). Runs only with
 * `--v8-flags=--expose-gc,--min-semi-space-size=64` (`deno task test:alloc`).
 *
 * The System runs by hand with a built context (as `kit_grid_colliders_alloc_test.ts` does), so
 * only the magnet pass is measured; the collectibles have no body, so no kind changes happen.
 *
 * @module
 */

import { assert } from "@std/assert";
import type { EntityWith } from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { kitPlugins } from "../kit_plugin.ts";
import { handContext, kitGame } from "../combat/kit_test_support.ts";
import { magnetSystem } from "./magnet_system.ts";

const COLLECTIBLES = 64;

Deno.test({
  name: "kitPickups.magnet pulling 32 of 64 collectibles does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const game = kitGame([kitPlugins.pickups()]);
    try {
      const world = game.world;
      const players = [
        world.spawn({ transform: {}, playerInput: { slot: 0 } }),
        world.spawn({ transform: { position: { x: 20, y: 0, z: 0 } }, playerInput: { slot: 1 } }),
      ];
      const collectibles: EntityWith<"transform">[] = [];
      const homes: number[] = [];
      for (let i = 0; i < COLLECTIBLES; i++) {
        // Even ones 1-2 m from a Player (inside the 3 m radius), odd ones 10 m away.
        const x = i % 2 === 0 ? 1 + (i % 4) * 0.25 : 10;
        homes.push(x);
        collectibles.push(world.spawn({
          transform: { position: { x, y: 0, z: 0 } },
          collectible: { item: "coin", magnetRadiusM: 3 },
        }));
      }
      const context = handContext(game, { players, collectibles });
      const run = () => {
        for (let i = 0; i < collectibles.length; i++) {
          collectibles[i].transform.position.x = homes[i];
        }
        magnetSystem.run(world, context);
      };
      run();
      assert(collectibles[0].transform.position.x < homes[0], "the near ones are pulled");
      assert(collectibles[1].transform.position.x === homes[1], "the far ones stay");
      await assertNoAllocation({ label: "kitPickups.magnet", warmUp: 5_000, iteration: run });
    } finally {
      game.stop();
    }
  },
});
