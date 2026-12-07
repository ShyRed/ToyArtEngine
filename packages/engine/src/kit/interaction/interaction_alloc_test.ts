/**
 * PERF-05 allocation gate for `kitInteraction.focus` (M16 contract §4): one Player Character among
 * 32 interactables, the focus moving between them each run (no press). Runs only with
 * `--v8-flags=--expose-gc,--min-semi-space-size=64` (`deno task test:alloc`).
 *
 * The System runs by hand with a built context (as `kit_grid_colliders_alloc_test.ts` does), so
 * only the focus pass is measured.
 *
 * @module
 */

import { assert } from "@std/assert";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { kitPlugins } from "../kit_plugin.ts";
import { handContext, kitGame } from "../combat/kit_test_support.ts";
import { interactionFocusSystem } from "./interaction_system.ts";

const INTERACTABLES = 32;

Deno.test({
  name: "kitInteraction.focus over 32 interactables does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const game = kitGame([kitPlugins.interaction()]);
    try {
      const world = game.world;
      const hero = world.spawn({ transform: {}, playerInput: { slot: 0 } });
      const interactables = [];
      for (let i = 0; i < INTERACTABLES; i++) {
        interactables.push(world.spawn({
          transform: { position: { x: (i % 8) * 0.5 - 2, y: 0, z: Math.floor(i / 8) * 0.5 } },
          interactable: { rangeM: 2 },
        }));
      }
      const context = handContext(game, { players: [hero], interactables });
      let step = 0;
      const run = () => {
        hero.transform.position.x = (step++ % 8) * 0.5 - 2; // the focus moves along the row
        interactionFocusSystem.run(world, context);
      };
      run();
      assert(world.resource("interactionFocus").focus(0) !== null, "something is focused");
      await assertNoAllocation({ label: "kitInteraction.focus", warmUp: 5_000, iteration: run });
    } finally {
      game.stop();
    }
  },
});
