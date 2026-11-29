/**
 * Tests of the demo Plugin's rules that the smoke test does not reach: landing Trauma and the last
 * gear's cheer. (The HUD parts counter is tested in `demo_smoke_test.ts` with the UI.)
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { entityByUid, playerOf, startDemo, stepUntil } from "./testing/demo_test_kit.ts";

Deno.test("a hard landing plays thud and adds 0.2 Trauma to the camera", async () => {
  const game = await startDemo("level.shelf-one");
  const camera = entityByUid(game, "camera")!.camera!;
  await stepUntil(game, () => playerOf(game).characterState!.grounded, 10, "standing");
  game.input.press("jump", { ticks: 20 });
  let peakTrauma = 0;
  for (let tick = 0; tick < 70; tick++) {
    game.step(1);
    peakTrauma = Math.max(peakTrauma, camera.trauma);
  }
  assertEquals(game.haptics.lastPlay?.effect, "thud");
  assert(peakTrauma > 0.15 && peakTrauma <= 0.2, `peak trauma ${peakTrauma}`);
  game.stop();
});

Deno.test("the last gear of a Level makes the wind-up toy cheer (animator trigger won)", async () => {
  const game = await startDemo("level.shelf-one");
  for (let i = 2; i <= 5; i++) entityByUid(game, `shelf-one-gear-${i}`)!.gear!.collected = true;
  const pose = playerOf(game).animatorPose!;
  game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 60 });
  await stepUntil(game, () => game.world.resource("progress").collected.size === 1, 60, "gear 1");
  await stepUntil(game, () => pose.layers[0].state === "victory", 2, "the victory state");
  game.step(Math.ceil(1.2 * 60) + 30); // the 1.2 s victory clip, then back to locomotion
  assertEquals(pose.layers[0].state, "locomotion");
  game.stop();
});
