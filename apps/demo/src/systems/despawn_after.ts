/**
 * Component `despawnAfter` and System `demo.despawnAfter` (M03 contract §13.5): despawn an Entity a
 * fixed number of Ticks later, so a feel effect on it (a gear's pickup squash) plays out first.
 *
 * Counting Ticks instead of seconds keeps it deterministic: the same input despawns the Entity at
 * the same Tick headless and in the browser.
 *
 * @module
 */

import { type ComponentData, defineComponent, defineSystem, field } from "@toyart/engine";

/** Despawns the Entity after `ticks` more Ticks. */
export const DespawnAfter = defineComponent("despawnAfter", {
  doc:
    "Despawns the Entity after `ticks` more Ticks (lets a pickup squash play out before the despawn).",
  fields: {
    ticks: field.integer({
      default: 1,
      min: 0,
      doc: "Ticks left. demo.despawnAfter counts it down once per Tick and despawns at 0.",
    }),
  },
});

declare module "@toyart/engine" {
  interface ComponentTypes {
    despawnAfter: ComponentData<typeof DespawnAfter>;
  }
}

/**
 * The number of Ticks that cover `seconds` at the fixed Tick delta (at least 1), for
 * `despawnAfter.ticks`: 0.27 s at 60 Hz is 16 Ticks.
 */
export function ticksFor(seconds: number, fixedDelta: number): number {
  return Math.max(1, Math.round(seconds / fixedDelta));
}

/**
 * postTick: counts every `despawnAfter.ticks` down by one and despawns the Entity when it reaches
 * 0. The despawn applies at the flush after the phase.
 */
export const despawnAfter = defineSystem({
  doc: "Counts despawnAfter.ticks down once per Tick and despawns the Entity at 0.",
  phase: "postTick",
  queries: { expiring: { with: ["despawnAfter"] } },
  run(world, { queries }) {
    const expiring = queries.expiring.entities; // index loop: allocation-free
    for (let i = 0; i < expiring.length; i++) {
      const entity = expiring[i];
      entity.despawnAfter.ticks = Math.max(0, entity.despawnAfter.ticks - 1);
      if (entity.despawnAfter.ticks === 0) world.despawn(entity);
    }
  },
});
