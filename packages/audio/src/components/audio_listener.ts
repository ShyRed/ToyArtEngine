/**
 * `audioListener` (AUD-04, M14 contract §7.1, §7.2): the Player hears from this Entity. The engine
 * glue reads it when it computes the Listener pose; the first active one wins.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** "audioListener": the listener sits at this Entity (oriented by the camera). */
export const AudioListener = defineComponent("audioListener", {
  doc: "Hears for the Player: the listener sits at this Entity (oriented by the camera).",
  fields: { active: field.boolean({ default: true }) },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    audioListener: ComponentData<typeof AudioListener>;
  }
}
