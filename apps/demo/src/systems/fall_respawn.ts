/**
 * System `demo.fallRespawn`: a Player Character that fell through a gap comes back at a safe point.
 *
 * @module
 */

import { defineSystem, teleport } from "@toyart/engine";

/**
 * tick: every Entity with `fallRespawn` whose position dropped below `belowY` is teleported to
 * `point`. `teleport` also clears the Character Controller's ground, carry and coyote state, so
 * the fall leaves no momentum behind.
 */
export const fallRespawn = defineSystem({
  doc: "Teleports Entities that fell below fallRespawn.belowY back to fallRespawn.point.",
  queries: { fallers: { with: ["transform", "fallRespawn"] } },
  run(world, { queries }) {
    const fallers = queries.fallers.entities; // index loop: allocation-free
    for (let i = 0; i < fallers.length; i++) {
      const entity = fallers[i];
      if (entity.transform.position.y >= entity.fallRespawn.belowY) continue;
      teleport(world, entity.id, entity.fallRespawn.point);
    }
  },
});
