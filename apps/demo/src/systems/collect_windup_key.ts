/**
 * System `demo.collectWindupKey` (M22 contract §17): the lost wind-up key at the end of the
 * windowsill is the demo's last pickup. A Player Character touching it finds it: `progress`
 * remembers it (the HUD then shows "Thanks for playing", `src/ui/thanks_banner.ts`), it bursts,
 * plays the pickup sound, squashes and despawns, and the toy cheers.
 *
 * @module
 */

import { defineSystem, emitParticles, fireAnimatorTrigger, squash } from "@toyart/engine";
import { ticksFor } from "../ticks.ts";

/** Seconds the key's pickup squash plays before it despawns. */
export const KEY_DESPAWN_S = 0.5;

/**
 * postTick, after physics wrote back: on `triggerEntered` of a `windupKey` by an Entity with
 * `playerInput`, mark the key found, set `progress.windupKeyFound`, burst, play `feel.pickup`,
 * squash it, despawn it after {@link KEY_DESPAWN_S}, rumble the finder's pad and fire the finder's
 * animator trigger `victory`.
 */
export const collectWindupKey = defineSystem({
  doc:
    "A Player Character touching the wind-up key finds it: progress.windupKeyFound, burst, pickup sound and squash, despawn, cheer.",
  phase: "postTick",
  after: ["physicsWriteback"],
  reads: ["triggerEntered"],
  run(world, { events }) {
    for (const hit of events.read("triggerEntered")) {
      if (hit.trigger === null || hit.other === null) continue;
      const key = world.get(hit.trigger);
      if (key?.windupKey === undefined || key.windupKey.found) continue;
      const slot = world.get(hit.other)?.playerInput?.slot;
      if (slot === undefined) continue;
      key.windupKey.found = true;
      world.resource("progress").windupKeyFound = true;
      if (key.transform !== undefined) {
        emitParticles(world, "collectBurst", key.transform.position);
        world.resource("audio").play("feel.pickup", { position: key.transform.position });
      }
      squash(world, key, "pickup");
      const fixedDelta = world.resource("time").fixedDelta;
      world.add(key, "despawnAfter", { ticks: ticksFor(KEY_DESPAWN_S, fixedDelta) });
      world.resource("haptics").play("tick", { slot });
      fireAnimatorTrigger(world, hit.other, "victory");
    }
  },
});
