/**
 * Feel Component `squash` (ANI-02, M03 contract §10.2). Visual.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Volume-preserving squash and stretch triggered by squash(). */
export const Squash = defineComponent("squash", {
  doc: "Volume-preserving squash and stretch triggered by squash() (ANI-02).",
  visual: true,
  fields: {
    kind: field.enum(["none", "land", "jump", "anticipate", "impact", "pickup"], {
      default: "none",
    }),
    startTick: field.tick(), // -1 = never (core's tick default)
    intensity: field.number({ default: 1, min: 0, max: 1 }),
    /** Per-Entity multiplier on the profile amounts (bigger toys squash less: 0.5). */
    amount: field.number({ default: 1, min: 0, max: 2 }),
    /** Velocity-driven airborne stretch (squash.airborne); false for props that never jump. */
    airborne: field.boolean({ default: true }),
    lastY: field.number({ unit: "m" }), // state
    airStretch: field.number({ default: 1 }), // state: current airborne stretch (spring)
    airVelocity: field.number({}), // state
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    squash: ComponentData<typeof Squash>;
  }
}
