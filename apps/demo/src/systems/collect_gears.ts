/**
 * System `demo.collectGears` (M02 contract §11.3, M03 contract §13.5, M04 §14.7): a Player Character
 * touching a gear collects it, with a particle burst and a pickup squash; the last gear of a Level
 * makes the wind-up toy cheer.
 *
 * @module
 */

import {
  defineSystem,
  emitParticles,
  type EntityWith,
  fireAnimatorTrigger,
  type LocalPlayerSlot,
  squash,
  styleChannel,
} from "@toyart/engine";
import { gearKey } from "../progress.ts";
import { ticksFor } from "../ticks.ts";

/** Style Vector channels of the pickup squash timing (looked up once, read per pickup). */
const PICKUP_UP_S = styleChannel("animation.squash.pickup.upS");
const PICKUP_SHRINK_S = styleChannel("animation.squash.pickup.shrinkS");

/**
 * postTick, after physics wrote back: on `triggerEntered` of a `gear` by an Entity with
 * `playerInput`:
 *
 * 1. mark `gear.collected` (later touches of the same gear do nothing), remember its Stable ID
 *    in `progress.collected` and count it for the collecting Local Player
 *    (`progress.collectedBySlot`, M20 §13.3);
 * 2. emit a `collectBurst` at the gear, play the Style Preset's `feel.pickup` sound there (M14
 *    §17.2) and start its `pickup` squash (it pops up, then shrinks);
 * 3. despawn it once the squash has played: `despawnAfter` with the preset's pickup duration
 *    (`upS + shrinkS`, 16 Ticks at 60 Hz in both shipped presets);
 * 4. tick the rumble on the collecting Player's gamepad (`{ slot }`);
 * 5. when no gear of the Level is left, fire the Player's animator trigger `won` (its victory
 *    clip; visual only).
 */
export const collectGears = defineSystem({
  doc:
    "A Player Character touching a gear collects it: remember it, burst, pickup sound, pickup squash, despawn after it, tick the rumble; the last gear cheers.",
  phase: "postTick",
  after: ["physicsWriteback"],
  reads: ["triggerEntered"],
  queries: { gears: { with: ["gear"] } },
  run(world, { events, queries }) {
    for (const hit of events.read("triggerEntered")) {
      if (hit.trigger === null || hit.other === null) continue;
      const gear = world.get(hit.trigger);
      if (gear?.gear === undefined || gear.gear.collected) continue;
      const slot = world.get(hit.other)?.playerInput?.slot;
      if (slot === undefined) continue;
      gear.gear.collected = true;
      const progress = world.resource("progress");
      progress.collected.add(gearKey(gear));
      progress.collectedBySlot[slot] += 1;

      if (gear.transform !== undefined) {
        emitParticles(world, "collectBurst", gear.transform.position);
        world.resource("audio").play("feel.pickup", { position: gear.transform.position });
      }
      squash(world, gear, "pickup");
      const style = world.resource("style").vector;
      const squashSeconds = style[PICKUP_UP_S] + style[PICKUP_SHRINK_S];
      const fixedDelta = world.resource("time").fixedDelta;
      world.add(gear, "despawnAfter", { ticks: ticksFor(squashSeconds, fixedDelta) });

      world.resource("haptics").play("tick", { slot: slot as LocalPlayerSlot });
      if (allGearsCollected(queries.gears.entities)) {
        fireAnimatorTrigger(world, hit.other, "won");
      }
    }
  },
});

/** True when every gear of the current Level is collected (despawning ones included). */
function allGearsCollected(gears: readonly EntityWith<"gear">[]): boolean {
  for (let i = 0; i < gears.length; i++) {
    if (!gears[i].gear.collected) return false;
  }
  return true;
}
