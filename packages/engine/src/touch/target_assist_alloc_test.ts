/**
 * PERF-05 allocation gates for Target Assist (M18 contract §12.6): `nearestTarget` over 32 Assist
 * Targets (explicit and implicit kit enemies), `engine.targetAssistFace` with an active assist and a
 * Player Character, and `engine.targetAssistAim` with a view projecting a target near the canvas
 * centre. Runs only with `--expose-gc` (`deno task test:alloc`).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { AnySystemDefinition } from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { axisScaleCell } from "@toyart/input";
import { handContext, kitGame } from "../kit/combat/kit_test_support.ts";
import { kitPlugins } from "../kit/kit_plugin.ts";
import type { TargetAssistState } from "./target_assist.ts";
import { targetAssistAimSystem, targetAssistFaceSystem } from "./target_assist_systems.ts";

const TARGETS = 32;

Deno.test({
  name: "nearestTarget, targetAssistFace and targetAssistAim do not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const game = kitGame([kitPlugins.combat(), kitPlugins.enemies()], {
      targetAssist: { autoFace: { actions: ["interact"], rangeM: 6 } },
    });
    try {
      const world = game.world;
      const hero = world.spawn({
        transform: {},
        playerInput: { slot: 0 },
        characterIntent: {},
      });
      for (let i = 0; i < TARGETS; i++) {
        const position = { x: (i % 8) - 4, y: 0, z: -1 - Math.floor(i / 8) };
        world.spawn(
          i % 2 === 0
            ? { transform: { position }, assistTarget: { weight: 1 + (i % 3) } }
            : { transform: { position }, contactDamage: {} },
        );
      }
      const assist = game.targetAssist as TargetAssistState;
      // The aim assist setting owns `alwaysOn` (M18 §3), so the gate turns it on there.
      game.settings.update({ accessibility: { aimAssist: true } });
      assist.view = {
        projectEntity(_entity, _offset, out) {
          out.x = 402;
          out.y = 299;
          return true;
        },
        viewportWidth: () => 800,
        viewportHeight: () => 600,
      };
      game.step(2);
      const face = targetAssistFaceSystem as AnySystemDefinition;
      const aim = targetAssistAimSystem as AnySystemDefinition;
      const faceContext = handContext(game, { players: [hero] });
      const aimContext = handContext(game, {});
      aim.run(world, aimContext);
      assertEquals(axisScaleCell(game.input, "look")![0], 0.5, "the gate measures active aim");

      await assertNoAllocation({
        label: "targetAssist.nearestTarget",
        warmUp: 5_000,
        iteration: () => assist.nearestTarget(hero, 6),
      });
      await assertNoAllocation({
        label: "engine.targetAssistFace",
        warmUp: 5_000,
        iteration: () => face.run(world, faceContext),
      });
      await assertNoAllocation({
        label: "engine.targetAssistAim",
        warmUp: 5_000,
        iteration: () => aim.run(world, aimContext),
      });
    } finally {
      game.stop();
    }
  },
});
