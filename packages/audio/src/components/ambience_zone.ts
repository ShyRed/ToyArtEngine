/**
 * `ambienceZone` (AUD-11, M14 contract §11): an area's background, an Ambience Bed loop plus
 * Ambience Emitters that fire one-shots around the listener. The sound sources evaluate it.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Most Ambience Emitters one zone may hold. */
export const MAX_AMBIENCE_EMITTERS = 8;

/** "ambienceZone": a looping bed plus random one-shots while the listener is inside. */
export const AmbienceZone = defineComponent("ambienceZone", {
  doc: "An area's background: a looping bed plus random one-shots around the listener.",
  fields: {
    shape: field.enum(["box", "sphere"], { default: "box" }),
    size: field.vec3({ default: { x: 20, y: 8, z: 20 }, unit: "m" }),
    falloff: field.number({ default: 3, min: 0, max: 50, unit: "m" }),
    bed: field.string({
      maxLength: 128,
      doc: "Looping Sound Reference on the ambience bus; empty = none.",
    }),
    bedVolumeDb: field.number({ default: 0, min: -60, max: 12, doc: "Bed volume, dB." }),
    emitters: field.list(
      field.object({
        sound: field.string({ maxLength: 128, doc: "Sound Reference of each fire." }),
        minIntervalS: field.number({ default: 4, min: 0.1, max: 600, unit: "s" }),
        maxIntervalS: field.number({ default: 12, min: 0.1, max: 600, unit: "s" }),
        volumeDb: field.number({ default: -6, min: -60, max: 12, doc: "Volume, dB." }),
        volumeJitterDb: field.number({ default: 3, min: 0, max: 24, doc: "± dB per fire." }),
        minDistance: field.number({ default: 4, min: 0, max: 200, unit: "m" }),
        maxDistance: field.number({ default: 12, min: 0, max: 200, unit: "m" }),
      }),
      { maxLength: MAX_AMBIENCE_EMITTERS },
    ),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    ambienceZone: ComponentData<typeof AmbienceZone>;
  }
}
