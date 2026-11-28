/**
 * System `engine.playerIntent` (tick, after `engine.cameraControl`; M02 contract §10.2, ADR 0029):
 * for every Entity with `playerInput` and `characterIntent`, in query order: `move` from the move
 * Axis, `moveYawDeg` from the used camera's yaw, `jump` from the held jump Action, and press stamps
 * (`jumpPressedTick`, `dashPressedTick` = this Tick) when jump or dash went down this Tick.
 *
 * It never touches `characterState` (physics owns it) and allocates nothing: values are written
 * only when they change. All Players get the same input in M02.
 *
 * @module
 */

import { defineSystem } from "@toyart/core";
import { activeCameraYawDeg } from "@toyart/render";

/** engine.playerIntent: Actions -> characterIntent of the local Player's characters. */
export const playerIntentSystem = defineSystem({
  phase: "tick",
  after: ["engine.cameraControl"],
  queries: { players: { with: ["playerInput", "characterIntent"] } },
  doc:
    "Fills characterIntent of every playerInput Entity from the move Axis, the camera yaw and the jump and dash Actions.",
  run(world, { queries, time }) {
    const players = queries.players.entities;
    if (players.length === 0) return;
    const input = world.resource("input");
    const move = input.axis("move");
    const yawDeg = activeCameraYawDeg(world);
    const jumpHeld = input.held("jump");
    const jumpPressed = input.pressed("jump");
    const dashPressed = input.pressed("dash");
    const tick = time.tick;
    for (let index = 0; index < players.length; index++) {
      const intent = players[index].characterIntent;
      if (intent.move.x !== move.x) intent.move.x = move.x;
      if (intent.move.y !== move.y) intent.move.y = move.y;
      if (intent.moveYawDeg !== yawDeg) intent.moveYawDeg = yawDeg;
      if (intent.jump !== jumpHeld) intent.jump = jumpHeld;
      if (jumpPressed) intent.jumpPressedTick = tick;
      if (dashPressed) intent.dashPressedTick = tick;
    }
  },
});
