/**
 * Headless tests of the wind-up mouse (M04 §14.7): it patrols between its two ends with a pause at
 * each, bonks a Player that comes close (knockback away and up, hurt animations on both toys),
 * turns around, and waits out its cooldown before the next bonk. Nothing is lost by a bonk.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { type Entity, type HeadlessGame, teleport } from "@toyart/engine";
import { BONK_COOLDOWN_S } from "./enemies/mouse_bonk.ts";
import { MOUSE_ARRIVE_DISTANCE } from "./enemies/mouse_patrol.ts";
import {
  entityByUid,
  playerOf,
  startDemo,
  stepUntil,
  TOY_FIGURE_ACTION_LAYER,
} from "./testing/demo_test_kit.ts";

/** The Tabletop's mouse: patrols z = -3.5 from x = -10.5 to x = -4. */
function tabletopMouse(game: HeadlessGame): Entity {
  const mouse = entityByUid(game, "mouse-1");
  assert(mouse?.windupMouse !== undefined && mouse.characterIntent !== undefined);
  return mouse;
}

/** Puts the Player out of every mouse's way. */
function parkPlayer(game: HeadlessGame): void {
  teleport(game.world, playerOf(game).id, { x: 6, y: 0.5, z: 5 });
}

Deno.test("a mouse rolls to its far end, pauses there for pauseS, then rolls back", async () => {
  const game = await startDemo();
  parkPlayer(game);
  const mouse = tabletopMouse(game);
  const patrol = mouse.windupMouse!;
  assertEquals(patrol.returning, false);
  await stepUntil(game, () => patrol.returning, 300, "the arrival at the far end");
  assertAlmostEquals(mouse.transform!.position.x, patrol.to.x, MOUSE_ARRIVE_DISTANCE + 0.05);
  const pauseTicks = Math.round(patrol.pauseS * 60);
  assertEquals(patrol.pauseEndTick, game.time.tick - 1 + pauseTicks);
  game.step(pauseTicks - 2);
  assertEquals(mouse.characterIntent!.move, { x: 0, y: 0 }, "still pausing");
  game.step(3);
  assert(mouse.characterIntent!.move.x < 0, "rolling back");
  await stepUntil(game, () => !patrol.returning, 300, "the arrival back at the start");
  assertAlmostEquals(mouse.transform!.position.x, patrol.from.x, MOUSE_ARRIVE_DISTANCE + 0.05);
  game.stop();
});

Deno.test("a mouse bonks the Player: knockback away and up, hurt on both toys, the mouse turns", async () => {
  const game = await startDemo();
  const mouse = tabletopMouse(game);
  const player = playerOf(game);
  // Stand east of the mouse, in its path (it starts at x = -10.5 rolling toward +X).
  teleport(game.world, player.id, { x: -8.5, y: 0.5, z: -3.5 });
  await stepUntil(game, () => player.characterState!.mode === "stunned", 120, "the bonk");
  const velocity = player.characterState!.velocity;
  assert(velocity.x > 3, `knocked away from the mouse (+X): ${velocity.x}`);
  assert(velocity.y > 0, "and up");
  assertEquals(mouse.windupMouse!.returning, true, "the mouse turned around");
  assertEquals(game.world.resource("progress").collected.size, 0, "a bonk costs nothing");
  game.step(1);
  assertEquals(player.animatorPose!.layers[TOY_FIGURE_ACTION_LAYER].state, "hurt");
  assertEquals(mouse.animatorPose!.layers[TOY_FIGURE_ACTION_LAYER].state, "hurt");
  game.stop();
});

Deno.test("a mouse bonks at most once per cooldown", async () => {
  const game = await startDemo();
  const mouse = tabletopMouse(game);
  const player = playerOf(game);
  teleport(game.world, player.id, { x: -8.5, y: 0.5, z: -3.5 });
  await stepUntil(game, () => player.characterState!.mode === "stunned", 120, "the first bonk");
  const firstBonk = game.time.tick;
  game.step(30); // the stun is over and the Player has landed

  // Right next to the mouse again, inside its cooldown: no bonk.
  const at = mouse.transform!.position;
  teleport(game.world, player.id, { x: at.x + 0.4, y: 0.5, z: at.z });
  game.step(1);
  assertEquals(player.characterState!.mode === "stunned", false, "no bonk during the cooldown");

  // Once the cooldown is over, the next contact bonks again.
  const cooldownTicks = Math.round(BONK_COOLDOWN_S * 60);
  game.step(Math.max(0, firstBonk + cooldownTicks - game.time.tick));
  const now = mouse.transform!.position;
  teleport(game.world, player.id, { x: now.x + 0.4, y: 0.5, z: now.z });
  await stepUntil(game, () => player.characterState!.mode === "stunned", 3, "the second bonk");
  game.stop();
});

Deno.test("a Player passing high above a mouse is not bonked", async () => {
  const game = await startDemo();
  const mouse = tabletopMouse(game);
  const player = playerOf(game);
  const at = mouse.transform!.position;
  teleport(game.world, player.id, { x: at.x + 0.2, y: at.y + 1.5, z: at.z });
  game.step(1);
  assert(player.characterState!.mode !== "stunned");
  assertEquals(mouse.windupMouse!.bonkCooldownTick, -1);
  game.stop();
});
