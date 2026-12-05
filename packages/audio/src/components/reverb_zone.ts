/**
 * `reverbZone` (AUD-10, M14 contract §10): changes the reverb, and optionally muffles, while the
 * listener is inside. The sound sources evaluate it each Frame.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** The reverb presets a Reverb Zone may pick (§5.6). */
export const REVERB_ZONE_PRESETS = ["toyBox", "room", "cave"] as const;
/** One Reverb Zone preset. */
export type ReverbZonePreset = typeof REVERB_ZONE_PRESETS[number];

/** "reverbZone": a box or sphere that sets the reverb while the listener is inside. */
export const ReverbZone = defineComponent("reverbZone", {
  doc: "Changes the reverb (and optionally muffles) while the listener is inside.",
  fields: {
    shape: field.enum(["box", "sphere"], { default: "box" }),
    size: field.vec3({
      default: { x: 8, y: 4, z: 8 },
      unit: "m",
      doc: "Box size; sphere uses x as diameter.",
    }),
    falloff: field.number({ default: 1, min: 0, max: 20, unit: "m" }),
    preset: field.enum(REVERB_ZONE_PRESETS, { default: "room" }),
    wet: field.number({ default: -1, min: -1, max: 1, doc: "-1 = the preset's default wet." }),
    lowpassHz: field.number({
      default: 0,
      min: 0,
      max: 22000,
      doc: "0 = off; applied to sfx, ambience, voice.",
    }),
    priority: field.integer({ default: 0, min: 0, max: 99 }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    reverbZone: ComponentData<typeof ReverbZone>;
  }
}
