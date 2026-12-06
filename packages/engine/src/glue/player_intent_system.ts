/**
 * System `engine.playerIntent` (tick, after `engine.cameraControl`; M02 contract §10.2, ADR 0029;
 * per Local Player since M20 §9.1): for every Entity with `playerInput` and `characterIntent`, in
 * query order, from the Input of Local Player `playerInput.slot`: `move` from the move Axis,
 * `moveYawDeg` from the used camera's yaw, `jump` from the held jump Action, and press stamps
 * (`jumpPressedTick`, `dashPressedTick` = this Tick) when jump or dash went down this Tick.
 *
 * A slot that has not joined (`localPlayers.input(slot)` is null) or whose Player is `deviceLost`
 * gives neutral intent: move zero, jump false, no new press stamps. With one Player (local co-op
 * off) every Character reads slot 0, exactly as in M02.
 *
 * It never touches `characterState` (physics owns it) and allocates nothing: values are written
 * only when they change.
 *
 * @module
 */

import { defineSystem, type EntityWith } from "@toyart/core";
import type { GameInput } from "@toyart/input";
import { usedCameraYawDeg } from "@toyart/render";
import "../player_input.ts";

/** engine.playerIntent: each Local Player's Actions -> characterIntent of its Characters. */
export const playerIntentSystem = defineSystem({
  phase: "tick",
  after: ["engine.cameraControl"],
  queries: { players: { with: ["playerInput", "characterIntent"] } },
  doc:
    "Fills characterIntent of every playerInput Entity from its Local Player's move Axis, the camera yaw and the jump and dash Actions (neutral for unjoined or lost slots).",
  run(world, { queries, time }) {
    const players = queries.players.entities;
    if (players.length === 0) return;
    const localPlayers = world.resource("localPlayers");
    const yawDeg = usedCameraYawDeg(world);
    const tick = time.tick;
    for (let index = 0; index < players.length; index++) {
      const entity = players[index];
      const player = localPlayers.player(entity.playerInput.slot);
      // Written here, not in the helpers: a double passed to a call may be boxed (PERF-05).
      if (entity.characterIntent.moveYawDeg !== yawDeg) entity.characterIntent.moveYawDeg = yawDeg;
      if (player === null || player.state !== "active") writeNeutral(entity);
      else writeIntent(entity, player.input, tick);
    }
  },
});

/** Intent from one Local Player's Input. */
function writeIntent(
  entity: EntityWith<"playerInput" | "characterIntent">,
  input: GameInput,
  tick: number,
): void {
  const intent = entity.characterIntent;
  const move = input.axis("move");
  const jumpHeld = input.held("jump");
  if (intent.move.x !== move.x) intent.move.x = move.x;
  if (intent.move.y !== move.y) intent.move.y = move.y;
  if (intent.jump !== jumpHeld) intent.jump = jumpHeld;
  if (input.pressed("jump")) intent.jumpPressedTick = tick;
  if (input.pressed("dash")) intent.dashPressedTick = tick;
}

/** Neutral intent: no movement, no jump, no new press stamps. */
function writeNeutral(entity: EntityWith<"playerInput" | "characterIntent">): void {
  const intent = entity.characterIntent;
  if (intent.move.x !== 0) intent.move.x = 0;
  if (intent.move.y !== 0) intent.move.y = 0;
  if (intent.jump) intent.jump = false;
}
