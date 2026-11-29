/**
 * The sandbox wind-up toy faces where it walks (M04 §13.7 implementation note, stream I): the
 * generated toys face +Z in model space while a Character Controller's yaw 0 faces −Z, so
 * `prefab.windup-toy` turns its `model` by `offset.rotationDeg.y` 180. Driven along +X and −Z, the
 * toy's model forward (+Z rotated by the controller yaw plus the offset yaw) points along the
 * measured velocity.
 *
 * @module
 */

import { assert } from "@std/assert";
import { createGame, type EntityId, type HeadlessGame, quat } from "@toyart/engine";
import { sandboxProject } from "../toyart.project.ts";

/** A headless sandbox Game started on the assets demo Level. */
async function startAssetsDemo(): Promise<HeadlessGame> {
  const game = createGame({
    headless: true,
    project: sandboxProject,
    level: "level.assets-demo",
    seed: 1,
  });
  await game.start();
  return game;
}

/** XZ direction the model's +Z axis points at in the world (rotation about Y only). */
function modelForward(game: HeadlessGame, player: EntityId): { x: number; z: number } {
  const entity = game.world.get(player)!;
  const yaw = quat.yawOf(entity.transform!.rotation) +
    entity.model!.offset.rotationDeg.y * Math.PI / 180;
  return { x: Math.sin(yaw), z: Math.cos(yaw) };
}

Deno.test("the sandbox wind-up toy faces its walking direction", async () => {
  const game = await startAssetsDemo();
  try {
    const player = game.world.resource("stableIds").get("player")!;
    for (const stick of [{ x: 1, y: 0 }, { x: 0, y: 1 }]) {
      game.input.setAxis("move", stick, { ticks: 41 });
      await game.stepAsync(40);
      const velocity = game.world.get(player)!.characterState!.velocity;
      const speed = Math.hypot(velocity.x, velocity.z);
      assert(speed > 1, `the toy walks (${speed} m/s)`);
      const forward = modelForward(game, player);
      const alignment = (forward.x * velocity.x + forward.z * velocity.z) / speed;
      assert(alignment > 0.9, `model forward · walk direction = ${alignment.toFixed(3)}`);
    }
  } finally {
    game.stop();
  }
});
