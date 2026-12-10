/**
 * Target Assist (M18 contract §12.6): `nearestTarget` (highest weight, then nearest, weight 0 opts
 * out, kit enemies by default), auto-face through Character Intent until the controller faces the target (slot 0 only), sticky aim through
 * the `look` Axis scale, and nothing while inactive.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { axisScaleCell } from "@toyart/input";
import { createGame } from "../create_game.ts";
import { defineLevel } from "@toyart/world";
import { GROUND } from "../testing/test_levels.ts";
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

Deno.test("auto-face writes a tiny move toward the nearest target (one Tick without a controller turning)", () => {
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
    assertEquals(hero.characterIntent!.move, { x: 0, y: 0 }, "no characterState: the turn is over");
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

/** A headless Game with Rapier: ground and slot 0's Character Controller of `mode` at the origin. */
async function controllerGame(mode: "platformer" | "topDown") {
  const game = createGame({
    headless: true,
    targetAssist: { autoFace: { actions: ["interact"], rangeM: 6 } },
    level: defineLevel({
      name: "autoFace",
      entities: [GROUND, {
        name: { value: "hero" },
        transform: { position: { x: 0, y: 0.5, z: 0 } },
        characterController: { movement: { mode } },
        playerInput: {},
      }],
    }),
  });
  await game.start();
  await game.loadAutomation();
  game.step(1); // the aimAssist setting owns alwaysOn from the first Frame on
  game.settings.update({ accessibility: { aimAssist: true } });
  const hero = game.world.findByName("hero")!;
  return { game, facing: () => hero.characterState!.facingYawDeg };
}

Deno.test("auto-face turns a platformer Character all the way round at its turn speed", async () => {
  const { game, facing } = await controllerGame("platformer");
  try {
    game.step(30);
    assertAlmostEquals(facing(), -90, 1e-6, "faces +X at rest");
    game.world.spawn({ transform: at(-3), assistTarget: {} });
    game.input.press("interact", { ticks: 1 });
    game.step(30);
    assertAlmostEquals(facing(), 90, 1e-6, "faces the target at -X, not turned back to +X");
    game.step(10);
    assertAlmostEquals(facing(), 90, 1e-6, "and keeps that side");
  } finally {
    game.stop();
  }
});

Deno.test("auto-face turns a top-down Character until it faces the target", async () => {
  const { game, facing } = await controllerGame("topDown");
  try {
    game.step(5);
    game.world.spawn({ transform: at(0, 3), assistTarget: {} }); // behind: +Z is yaw 180
    game.input.press("interact", { ticks: 1 });
    game.step(40);
    assertAlmostEquals(Math.abs(facing()), 180, 1e-3);
  } finally {
    game.stop();
  }
});

Deno.test("sticky aim never counts a local Player Character", () => {
  const game = kitGame([]);
  try {
    const hero = game.world.spawn({
      transform: at(0, -5),
      assistTarget: {},
      playerInput: { slot: 0 },
    });
    const state = game.targetAssist as TargetAssistState;
    state.view = {
      projectEntity(entity, _offset, out) {
        if (entity.id !== hero.id) return false;
        out.x = 400;
        out.y = 300;
        return true;
      },
      viewportWidth: () => 800,
      viewportHeight: () => 600,
    };
    const cell = axisScaleCell(game.input, "look")!;
    game.targetAssist.alwaysOn = true;
    game.step(1);
    assertEquals(cell[0], 1);
  } finally {
    game.stop();
  }
});

Deno.test("only slot 0's Player Character auto-faces", async () => {
  const game = kitGame([], {
    localPlayers: { max: 2 },
    targetAssist: { autoFace: { actions: ["interact"], rangeM: 6 } },
  });
  await game.start();
  await game.loadAutomation();
  try {
    const world = game.world;
    game.automation!.localPlayers.join("none");
    const second = world.spawn({ transform: at(0), playerInput: { slot: 1 }, characterIntent: {} });
    world.spawn({ transform: at(0, -3), assistTarget: {} });
    game.targetAssist.alwaysOn = true;
    game.localPlayers.input(1)!.press("interact", { ticks: 1 });
    game.step(1);
    assertEquals(second.characterIntent!.move, { x: 0, y: 0 });
  } finally {
    game.stop();
  }
});
