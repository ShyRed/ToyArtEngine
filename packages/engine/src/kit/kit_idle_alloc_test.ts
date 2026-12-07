/**
 * PERF-05 allocation gates for kit Systems that run every Tick in an idle Game (M16 invariant 6):
 * `kitFlags.drain` with no Flag change queued, `kitDialogue.run` with no dialogue open, and
 * `kitTransformations.play` with nothing playing. Runs only with `--expose-gc` (`deno task
 * test:alloc`).
 *
 * Each System runs by hand with a built context (as the other kit gates do), so only its pass is
 * measured.
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import type { AnySystemDefinition } from "@toyart/core";
import { kitPlugins } from "./kit_plugin.ts";
import { handContext, kitGame } from "./combat/kit_test_support.ts";
import { createFlagsPlugin } from "./flags/flags_plugin.ts";

/** The System `name` of `plugin` (a definition, as every kit System is). */
function systemOf(plugin: { systems: Readonly<Record<string, unknown>> }, name: string) {
  return plugin.systems[name] as AnySystemDefinition;
}

Deno.test({
  name: "idle kitFlags.drain, kitDialogue.run and kitTransformations.play do not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const dialogue = kitPlugins.dialogue();
    const transformations = kitPlugins.transformations();
    const flags = createFlagsPlugin();
    const game = kitGame([flags, kitPlugins.interaction(), dialogue, transformations]);
    try {
      const world = game.world;
      game.step(2); // links the Game, settles the (empty) transformation list
      const context = handContext(game, {});
      const drain = systemOf(flags, "drain");
      const run = systemOf(dialogue, "run");
      const play = systemOf(transformations, "play");
      await assertNoAllocation({
        label: "kitFlags.drain",
        warmUp: 5_000,
        iteration: () => drain.run(world, context),
      });
      await assertNoAllocation({
        label: "kitDialogue.run",
        warmUp: 5_000,
        iteration: () => run.run(world, context),
      });
      await assertNoAllocation({
        label: "kitTransformations.play",
        warmUp: 5_000,
        iteration: () => play.run(world, context),
      });
    } finally {
      game.stop();
    }
  },
});
