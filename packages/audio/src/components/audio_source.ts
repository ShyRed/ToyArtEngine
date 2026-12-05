/**
 * `audioSource` (AUD-04, M14 contract §7.1): plays a sound at an Entity, an ambient loop, a machine
 * hum, a music box. Started by the audio Plugin's `audio.sources` System once audio runs.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";
import { PLAY_BUS_NAMES } from "../audio_types.ts";

/** "audioSource": plays a Sound Reference at this Entity (looping and spatial by default). */
export const AudioSource = defineComponent("audioSource", {
  doc: "Plays a sound at this Entity: an ambient loop, a machine hum, a music box.",
  fields: {
    sound: field.string({
      maxLength: 128,
      doc: "Sound Reference (audio.*, sfx.*, feel.*); empty = no sound.",
    }),
    autoplay: field.boolean({ default: true, doc: "Start when the Entity appears." }),
    loop: field.boolean({ default: true }),
    bus: field.enum(PLAY_BUS_NAMES, { default: "sfx" }),
    volumeDb: field.number({ default: 0, min: -60, max: 12, doc: "Volume, dB." }),
    pitch: field.number({ default: 1, min: 0.25, max: 4, unit: "ratio" }),
    spatial: field.boolean({ default: true, doc: "Pan and attenuate by the listener." }),
    refDistance: field.number({ default: 2, min: 0.1, max: 100, unit: "m" }),
    maxDistance: field.number({ default: 30, min: 1, max: 1000, unit: "m" }),
    rolloff: field.number({ default: 1, min: 0, max: 10 }),
    caption: field.string({ maxLength: 96, doc: "String Table key; empty = none." }),
    indicate: field.boolean({ default: false, doc: "Show a sound cue indicator while playing." }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    audioSource: ComponentData<typeof AudioSource>;
  }
}
