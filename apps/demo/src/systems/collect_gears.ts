/**
 * System `demo.collectGears` (M02 contract §11.3): a Player Character touching a gear collects it.
 *
 * @module
 */

import { defineSystem } from "@toyart/engine";

/**
 * postTick, after physics wrote back: on `triggerEntered` of a `gear` by an Entity with
 * `playerInput`, despawn the gear, remember its name in `progress.collected` and tick the rumble.
 */
export const collectGears = defineSystem({
  doc:
    "A Player Character touching a gear collects it: despawn, remember its name, tick the rumble.",
  phase: "postTick",
  after: ["physicsWriteback"],
  reads: ["triggerEntered"],
  run(world, { events }) {
    for (const hit of events.read("triggerEntered")) {
      if (hit.trigger === null || hit.other === null) continue;
      const gear = world.get(hit.trigger);
      if (gear?.gear === undefined || gear.gear.collected) continue;
      if (world.get(hit.other)?.playerInput === undefined) continue;
      gear.gear.collected = true; // the despawn applies at the flush after this phase
      if (gear.name !== undefined) world.resource("progress").collected.add(gear.name.value);
      world.despawn(gear);
      world.resource("haptics").play("tick");
    }
  },
});
