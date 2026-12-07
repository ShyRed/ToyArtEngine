/**
 * Target Assist (M18 contract §12.6): `nearestTarget` (highest weight, then nearest, weight 0 opts
 * out, kit enemies by default), auto-face through Character Intent for one Tick, sticky aim through
 * the `look` Axis scale, and nothing while inactive.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { axisScaleCell } from "@toyart/input";
import { kitGame } from "../kit/combat/kit_test_support.ts";
import { kitPlugins } from "../kit/kit_plugin.ts";
import type { TargetAssistState } from "./target_assist.ts";
import { AUTO_FACE_MOVE } from "./target_assist_systems.ts";

const at = (x: number, z = 0) => ({ position: { x, y: 0, z } });

Deno.test("nearestTarget: highest weight first, then nearest; weight 0 and out of range never", () => {
  const game = kitGame([]);
  try {
    const world = game.world;
    const hero = world.spawn({ transform: at(0) });
    const near = world.spawn({ transform: at(1), assistTarget: {} });
    const heavy = world.spawn({ transform: at(3), assistTarget: { weight: 2 } });
    world.spawn({ transform: at(0.5), assistTarget: { weight: 0 } });
    world.spawn({ transform: at(9), assistTarget: { weight: 5 } });
    const assist = game.targetAssist;
    assertEquals(assist.nearestTarget(hero, 6)?.id, heavy.id);
    assertEquals(assist.nearestTarget(hero, 2)?.id, near.id);
    assertEquals(assist.nearestTarget(hero, 0.2), null);
  } finally {
    game.stop();
  }
});

Deno.test("kit platformer enemies and hostile NPCs are Assist Targets by default", () => {
  const game = kitGame([kitPlugins.combat(), kitPlugins.enemies()]);
  try {
    const world = game.world;
    const hero = world.spawn({ transform: at(0) });
    const stompy = world.spawn({ transform: at(2), stompable: {} });
    const hostile = world.spawn({ transform: at(1), contactDamage: {} });
    assertEquals(game.targetAssist.nearestTarget(hero, 6)?.id, hostile.id);
    world.add(hostile, "assistTarget", { weight: 0 });
    assertEquals(game.targetAssist.nearestTarget(hero, 6)?.id, stompy.id, "weight 0 opts out");
  } finally {
    game.stop();
  }
});

function faceGame() {
  const game = kitGame([], { targetAssist: { autoFace: { actions: ["interact"], rangeM: 6 } } });
  const world = game.world;
  const hero = world.spawn({ transform: at(0), playerInput: { slot: 0 }, characterIntent: {} });
  return { game, hero };
}

Deno.test("auto-face writes a tiny move toward the nearest target for that Tick only", () => {
  const { game, hero } = faceGame();
  try {
    game.world.spawn({ transform: at(0, -3), assistTarget: {} });
    game.targetAssist.alwaysOn = true;
    game.input.press("interact", { ticks: 1 });
    game.step(1);
    const move = hero.characterIntent!.move;
    assertAlmostEquals(move.x, 0, 1e-12);
    assertAlmostEquals(move.y, AUTO_FACE_MOVE, 1e-12, "forward is -Z at yaw 0");
    game.step(1);
    assertEquals(hero.characterIntent!.move, { x: 0, y: 0 }, "the next Tick reads input again");
  } finally {
    game.stop();
  }
});

Deno.test("auto-face does nothing while inactive, with move input or with no target", () => {
  const { game, hero } = faceGame();
  try {
    game.world.spawn({ transform: at(2), assistTarget: {} });
    game.input.press("interact", { ticks: 1 });
    game.step(1);
    assertEquals(hero.characterIntent!.move, { x: 0, y: 0 }, "not touch, not alwaysOn");
    game.targetAssist.alwaysOn = true;
    game.input.press("interact", { ticks: 1 });
    game.input.setAxis("move", { x: 0, y: 1 }, { ticks: 1 });
    game.step(1);
    assertEquals(hero.characterIntent!.move, { x: 0, y: 1 }, "move input wins");
  } finally {
    game.stop();
  }
});

Deno.test("sticky aim slows look while a target projects near the canvas centre", () => {
  const game = kitGame([]);
  try {
    const target = game.world.spawn({ transform: at(0, -5), assistTarget: {} });
    const state = game.targetAssist as TargetAssistState;
    let screenX = 400;
    state.view = {
      projectEntity(entity, _offset, out) {
        if (entity.id !== target.id) return false;
        out.x = screenX;
        out.y = 300;
        return true;
      },
      viewportWidth: () => 800,
      viewportHeight: () => 600,
    };
    const cell = axisScaleCell(game.input, "look")!;
    game.step(1);
    assertEquals(cell[0], 1, "inactive: no slowdown");
    game.targetAssist.alwaysOn = true;
    game.step(1);
    assertEquals(cell[0], 0.5);
    screenX = 400 + 60;
    game.step(1);
    assertEquals(cell[0], 1, "outside radiusPx 48");
    game.targetAssist.configure({ stickyAim: { radiusPx: 80, slowdown: 0.25 } });
    game.step(1);
    assertEquals(cell[0], 0.75);
    state.view = null;
    game.step(1);
    assert(cell[0] === 1, "no view (headless): off");
  } finally {
    game.stop();
  }
});
