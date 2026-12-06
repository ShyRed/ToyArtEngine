/**
 * System `demo.coopMovement` (M20 §13.3): Player 2's Character moves like Player 1's.
 *
 * A joining Local Player's Character is spawned from the Player Prefab (`prefab.windup-player`),
 * whose Character Controller is in `platformer` mode. The Tabletop patches Player 1 to `topDown`
 * in its Level document, and a patch applies to that Level entry only, so this System copies Player
 * 1's movement mode and knobs onto every other Local Player's Character whose mode differs. It
 * runs once per spawn (the copy allocates; steady state reads two strings per Character).
 *
 * @module
 */

import { defineSystem, localPlayerCharacter } from "@toyart/engine";

/**
 * tick, after `engine.playerIntent`: every Character with `playerInput.slot` 1–3 takes Player 1's
 * `characterController.movement` when its mode differs.
 */
export const coopMovement = defineSystem({
  doc:
    "Gives Local Players 2-4 the movement mode of Player 1's Character (Levels patch it per Level).",
  after: ["engine.playerIntent"],
  queries: { players: { with: ["playerInput", "characterController"] } },
  run(world, { queries }) {
    const players = queries.players.entities;
    if (players.length < 2) return;
    const firstId = localPlayerCharacter(world, 0);
    const first = firstId === null ? undefined : world.get(firstId)?.characterController;
    if (first === undefined) return;
    for (let i = 0; i < players.length; i++) {
      const controller = players[i].characterController;
      if (players[i].playerInput.slot === 0 || controller.movement.mode === first.movement.mode) {
        continue;
      }
      controller.movement = structuredClone(first.movement);
    }
  },
});
