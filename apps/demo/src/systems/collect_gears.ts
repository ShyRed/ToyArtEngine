/**
 * System `demo.collectGears` (M02 contract §11.3, M03 contract §13.5): a Player Character touching
 * a gear collects it, with a particle burst and a pickup squash.
 *
 * @module
 */

import { defineSystem, emitParticles, squash, styleChannel } from "@toyart/engine";
import { ticksFor } from "./despawn_after.ts";

/** Style Vector channels of the pickup squash timing (looked up once, read per pickup). */
const PICKUP_UP_S = styleChannel("animation.squash.pickup.upS");
const PICKUP_SHRINK_S = styleChannel("animation.squash.pickup.shrinkS");

/**
 * postTick, after physics wrote back: on `triggerEntered` of a `gear` by an Entity with
 * `playerInput`:
 *
 * 1. mark `gear.collected` (later touches of the same gear do nothing) and remember its name in
 *    `progress.collected`;
 * 2. emit a `collectBurst` at the gear and start its `pickup` squash (it pops up, then shrinks);
 * 3. despawn it once the squash has played: `despawnAfter` with the preset's pickup duration
 *    (`upS + shrinkS`, 16 Ticks at 60 Hz in both shipped presets);
 * 4. tick the rumble.
 */
export const collectGears = defineSystem({
  doc:
    "A Player Character touching a gear collects it: remember its name, burst, pickup squash, despawn after it, tick the rumble.",
  phase: "postTick",
  after: ["physicsWriteback"],
  reads: ["triggerEntered"],
  run(world, { events }) {
    for (const hit of events.read("triggerEntered")) {
      if (hit.trigger === null || hit.other === null) continue;
      const gear = world.get(hit.trigger);
      if (gear?.gear === undefined || gear.gear.collected) continue;
      if (world.get(hit.other)?.playerInput === undefined) continue;
      gear.gear.collected = true;
      if (gear.name !== undefined) world.resource("progress").collected.add(gear.name.value);

      if (gear.transform !== undefined) {
        emitParticles(world, "collectBurst", gear.transform.position);
      }
      squash(world, gear, "pickup");
      const style = world.resource("style").vector;
      const squashSeconds = style[PICKUP_UP_S] + style[PICKUP_SHRINK_S];
      const fixedDelta = world.resource("time").fixedDelta;
      world.add(gear, "despawnAfter", { ticks: ticksFor(squashSeconds, fixedDelta) });

      world.resource("haptics").play("tick");
    }
  },
});
