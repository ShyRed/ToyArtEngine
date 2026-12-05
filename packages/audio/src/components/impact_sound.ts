/**
 * `impactSound` (AUD-12, M14 contract §12): makes a body sound when it hits things, by Surface and
 * impact force. The engine glue forwards physics `contactImpact` events to the sound sources.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** The Surfaces (§12); the impact System orders them by softness separately. */
export const SURFACES = [
  "felt",
  "wood",
  "plastic",
  "ceramic",
  "paper",
  "gelWater",
  "metal",
] as const;
/** The sound family of a body for impacts. */
export type Surface = typeof SURFACES[number];

/** "impactSound": plays a Surface's sound on impacts, louder and higher with force. */
export const ImpactSound = defineComponent("impactSound", {
  doc: "Makes this body sound when it hits things, by Surface and impact force.",
  fields: {
    surface: field.enum(["auto", ...SURFACES], {
      default: "auto",
      doc: "auto = from mesh.family.",
    }),
    sound: field.string({
      maxLength: 128,
      doc: "Overrides the Surface's sound; empty = by Surface.",
    }),
    minForce: field.number({ default: 2, min: 0, unit: "N" }),
    maxForce: field.number({ default: 80, min: 0.1, unit: "N" }),
    volumeDb: field.number({ default: 0, min: -60, max: 12, doc: "Volume, dB." }),
    cooldownMs: field.number({ default: 90, min: 0, max: 2000, doc: "Per-Entity cooldown, ms." }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    impactSound: ComponentData<typeof ImpactSound>;
  }
}
