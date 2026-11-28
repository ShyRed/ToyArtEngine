/**
 * Render Component `particleEmitter` (REN-15, M03 contract §9.3): a continuous particle source.
 * Visual.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";
import { PARTICLE_PRESET_NAMES } from "../particles/particle_presets.ts";

/** Continuous particle source at the Entity (plus offset). */
export const ParticleEmitter = defineComponent("particleEmitter", {
  doc: "Continuous particle source at the Entity (plus offset).",
  visual: true,
  fields: {
    preset: field.enum(PARTICLE_PRESET_NAMES, { default: "smoke" }),
    rate: field.number({ default: 2, unit: "1/s", min: 0, max: 200 }),
    active: field.boolean({ default: true }),
    offset: field.vec3({ default: { x: 0, y: 0, z: 0 }, unit: "m" }),
    seed: field.integer({ default: 0 }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    particleEmitter: ComponentData<typeof ParticleEmitter>;
  }
}
