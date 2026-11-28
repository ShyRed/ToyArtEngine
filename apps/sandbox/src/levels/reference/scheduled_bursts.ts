/**
 * Sandbox-only particle bursts at fixed Ticks (M03 contract §13.1): the reference Levels need a
 * sparkle and a landing puff that are a known number of Ticks into their lives when QA-04 captures
 * after 30 Ticks. Not engine API; gameplay code calls `emitParticles` directly (§9.3).
 *
 * Timing: the first run records `spawnTick` (the index of the first Tick after the spawn, 0 for a
 * Level loaded at start); the burst fires in the Tick whose index is `spawnTick + afterTicks`, so
 * `afterTicks: 18` fires in Tick 18 and the particles are 12 Ticks old after 30 Ticks.
 *
 * @module
 */

import {
  type ComponentData,
  defineComponent,
  defineSystem,
  emitParticles,
  field,
  PARTICLE_PRESET_NAMES,
} from "@toyart/engine";

/** Sandbox only: emit one particle burst this many Ticks after the Entity spawned. */
export const ScheduledBurst = defineComponent("scheduledBurst", {
  doc: "Sandbox only: emit one particle burst this many Ticks after the Entity spawned.",
  visual: true,
  fields: {
    preset: field.enum(PARTICLE_PRESET_NAMES, { default: "sparkle" }),
    afterTicks: field.integer({ default: 0, min: 0 }),
    seed: field.integer({ default: 1 }),
    spawnTick: field.tick(), // state: set on the first run (-1 before)
    done: field.boolean({ default: false }), // state
  },
});

declare module "@toyart/engine" {
  interface ComponentTypes {
    scheduledBurst: ComponentData<typeof ScheduledBurst>;
  }
}

/** System "sandboxReference.scheduledBursts", phase tick: emitParticles(world, preset, position, { seed }) once. */
export const scheduledBurstsSystem = defineSystem({
  doc: "Emits each scheduledBurst's particle burst once, afterTicks Ticks after it spawned.",
  queries: { bursts: { with: ["transform", "scheduledBurst"] } },
  run(world, { queries, time }) {
    const bursts = queries.bursts.entities; // index loop: allocation-free
    for (let i = 0; i < bursts.length; i++) {
      const burst = bursts[i].scheduledBurst;
      if (burst.done) continue;
      if (burst.spawnTick < 0) burst.spawnTick = time.tick;
      if (time.tick - burst.spawnTick < burst.afterTicks) continue;
      burst.done = true;
      emitParticles(world, burst.preset, bursts[i].transform.position, { seed: burst.seed });
    }
  },
});
