/**
 * System `kitCheckpoints.reach` (M16 contract §6; postTick after `physicsWriteback`, where this
 * Tick's trigger events are readable): a respawner entering a checkpoint's sensor makes it its
 * respawn point when the checkpoint's `order` is not lower than the current one's (or it has
 * none), emits `checkpointReached`, and plays the checkpoint's VFX and SFX on the client that
 * simulates the actor.
 *
 * @module
 */

import { defineSystem } from "@toyart/core";
import { kitSimulatesHere } from "../kit_simulates_here.ts";
import { playKitHaptic, playKitSfx, playKitVfx } from "../combat/kit_feedback.ts";
import { checkpointOf } from "./respawn_sequence.ts";
import { liveEntity } from "../combat/optional_events.ts";

/** System `kitCheckpoints.reach`. */
export const checkpointSystem = defineSystem({
  phase: "postTick",
  after: ["physicsWriteback"],
  reads: ["triggerEntered"],
  doc:
    "A respawner entering a checkpoint sensor makes it its respawn point (order not lower than the current one) and emits checkpointReached.",
  run(world, ctx) {
    const entered = ctx.events.read("triggerEntered");
    for (let i = 0; i < entered.length; i++) {
      const trigger = liveEntity(world, entered[i].trigger);
      const checkpoint = trigger?.checkpoint;
      if (trigger === undefined || checkpoint === undefined) continue;
      const actor = liveEntity(world, entered[i].other);
      const respawner = actor?.respawner;
      if (actor === undefined || respawner === undefined) continue;
      if (respawner.checkpoint === trigger.id || !kitSimulatesHere(world, actor.id)) continue;
      const current = checkpointOf(world, actor);
      if (current !== null && checkpoint.order < current.checkpoint!.order) continue;
      respawner.checkpoint = trigger.id;
      ctx.events.emit("checkpointReached", { checkpoint: trigger.id, actor: actor.id });
      const position = trigger.transform?.position;
      if (position !== undefined) {
        playKitVfx(world, checkpoint.vfx, position);
        playKitSfx(world, checkpoint.sfx, position);
      }
      playKitHaptic(world, actor.id, "tick");
    }
  },
});
