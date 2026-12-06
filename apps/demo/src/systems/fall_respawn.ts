/**
 * System `demo.fallRespawn`: a Player Character that fell through a gap comes back at a safe point.
 *
 * @module
 */

import { defineSystem, respawnNearGroup, teleport } from "@toyart/engine";

/**
 * tick: every Entity with `fallRespawn` whose position dropped below `belowY` comes back:
 *
 * - a Player Character while two or more Local Players are joined (M20 §13.3) respawns beside the
 *   group (`respawnNearGroup`: beside the nearest other Player, ground-checked), so it does not
 *   reappear at the Level start far from the others;
 * - otherwise (one Player, or no other Character to stand beside) it is teleported to `point`.
 *
 * Both teleports clear the Character Controller's ground, carry and coyote state, so the fall
 * leaves no momentum behind.
 */
export const fallRespawn = defineSystem({
  doc:
    "Brings back Entities that fell below fallRespawn.belowY: beside the group with two Local Players, else at fallRespawn.point.",
  queries: { fallers: { with: ["transform", "fallRespawn"] } },
  run(world, { queries }) {
    const together = world.resource("localPlayers").count >= 2;
    const fallers = queries.fallers.entities; // index loop: allocation-free
    for (let i = 0; i < fallers.length; i++) {
      const entity = fallers[i];
      if (entity.transform.position.y >= entity.fallRespawn.belowY) continue;
      if (together && entity.playerInput !== undefined && respawnNearGroup(world, entity.id)) {
        continue;
      }
      teleport(world, entity.id, entity.fallRespawn.point);
    }
  },
});
