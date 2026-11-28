/**
 * System `demo.portals` (M02 contract §11.3): entering an open portal switches Levels.
 *
 * @module
 */

import { defineSystem } from "@toyart/engine";
import { demoLevels } from "../levels/demo_levels.ts";

/**
 * postTick: on `triggerEntered` of a `portal` by a Player Character once the Player has collected
 * at least `portal.gearsNeeded` gears in total, request the target Level. The switch runs at the next Tick
 * boundary (Resource `level`), so a replay that crosses a portal is identical headless and in the
 * browser. An unknown target logs a warning and does nothing.
 */
export const portals = defineSystem({
  doc: "Entering an open portal requests its target Level at the next Tick boundary.",
  phase: "postTick",
  after: ["physicsWriteback"],
  reads: ["triggerEntered"],
  run(world, { events, log }) {
    for (const hit of events.read("triggerEntered")) {
      if (hit.trigger === null || hit.other === null) continue;
      const portal = world.get(hit.trigger)?.portal;
      if (portal === undefined) continue;
      if (world.get(hit.other)?.playerInput === undefined) continue;
      if (world.resource("progress").collected.size < portal.gearsNeeded) continue;
      const target = demoLevels[portal.target];
      if (target === undefined) {
        log.warn(`Portal target "${portal.target}" is not a key of demoLevels; ignored.`, {
          known: Object.keys(demoLevels),
        });
        continue;
      }
      world.resource("level").request(target);
    }
  },
});
