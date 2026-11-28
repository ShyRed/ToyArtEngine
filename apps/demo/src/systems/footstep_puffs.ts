/**
 * System `demo.footstepPuffs` (M04 §14.7, ANI-06): every footstep of an animated toy kicks up a
 * small `runDust` puff at its feet.
 *
 * Footsteps are clip events of the Animation Graphs (`content/anim/*.animgraph.json`, `events`):
 * the animator emits an `animationEvent` named `footstep` when a walk or run clip passes the moment
 * a foot lands. Animation events are visual (they depend on stop-motion stepping and animation
 * detail), so only visual consumers such as this one may read them, never gameplay.
 *
 * @module
 */

import { defineSystem, emitParticles } from "@toyart/engine";

/**
 * postTick, after `animation.animator`: on each `animationEvent` named `footstep`, emit `runDust`
 * at the Entity's feet (its position minus half its Character Controller's height).
 */
export const footstepPuffs = defineSystem({
  doc: "Turns footstep animation events into runDust puffs at the toy's feet (visual only).",
  phase: "postTick",
  after: ["animation.animator"],
  reads: ["animationEvent"],
  run(world, { events }) {
    for (const event of events.read("animationEvent")) {
      if (event.name !== "footstep" || event.entity === null) continue;
      const toy = world.get(event.entity);
      if (toy?.transform === undefined) continue;
      const { x, y, z } = toy.transform.position;
      const feet = y - (toy.characterController?.height ?? 0) / 2;
      emitParticles(world, "runDust", { x, y: feet, z });
    }
  },
});
