/**
 * Component `footsteps` and System `demo.footstepPuffs` (M04 §14.7, M22 §17): every step of a
 * walking toy kicks up a small `runDust` puff at its feet.
 *
 * Since M22 the Player is a Toy Figure on the engine's built-in graph `anim.toy-figure`, whose clips
 * carry no footstep events, so a step is counted by distance instead: a grounded Character that has
 * walked `strideM` metres (horizontally) since its last step takes the next one. Puffs are visual
 * only; nothing in gameplay reads `travelledM`.
 *
 * @module
 */

import {
  type ComponentData,
  defineComponent,
  defineSystem,
  emitParticles,
  field,
} from "@toyart/engine";

/** Puffs dust at the feet of a walking Character every `strideM` metres. */
export const Footsteps = defineComponent("footsteps", {
  doc:
    "Puffs runDust at the feet of a grounded Character every strideM metres it walks (visual only). Needs characterState.",
  visual: true,
  fields: {
    strideM: field.number({
      default: 0.7,
      min: 0.1,
      unit: "m",
      doc: "Distance between two steps (one foot to the other).",
    }),
    travelledM: field.number({
      runtime: true,
      unit: "m",
      doc: "State: metres walked since the last step.",
    }),
  },
});

declare module "@toyart/engine" {
  interface ComponentTypes {
    footsteps: ComponentData<typeof Footsteps>;
  }
}

/** Below this horizontal speed (m/s) a Character stands still and takes no step. */
export const FOOTSTEP_MIN_SPEED = 0.3;

/**
 * postTick: adds the horizontal distance each grounded `footsteps` Character moved this Tick to
 * `travelledM`; at `strideM` it emits `runDust` at the feet (position minus half the Character
 * Controller's height) and starts the next step. In the air or standing, the count rests.
 */
export const footstepPuffs = defineSystem({
  doc: "Puffs runDust at the feet of a walking toy once per stride (visual only).",
  phase: "postTick",
  queries: { walkers: { with: ["footsteps", "characterState", "transform"] } },
  run(world, { queries, time }) {
    const walkers = queries.walkers.entities; // index loop: allocation-free
    for (let i = 0; i < walkers.length; i++) {
      const toy = walkers[i];
      const state = toy.characterState;
      const speed = Math.hypot(state.velocity.x, state.velocity.z);
      if (!state.grounded || speed < FOOTSTEP_MIN_SPEED) continue;
      const steps = toy.footsteps;
      steps.travelledM += speed * time.fixedDelta;
      if (steps.travelledM < steps.strideM) continue;
      steps.travelledM -= steps.strideM;
      const { x, y, z } = toy.transform.position;
      const feet = y - (toy.characterController?.height ?? 0) / 2;
      emitParticles(world, "runDust", { x, y: feet, z });
    }
  },
});
