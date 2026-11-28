/**
 * Style events (M03 contract §4.9).
 *
 * @module
 */

import { defineEvent, type EventData, field } from "@toyart/core";

/** A style transition or layer fade finished in this Tick. */
export const StyleTransitionFinished = defineEvent("styleTransitionFinished", {
  doc: "A style transition or layer fade finished in this Tick.",
  fields: {
    id: field.integer({}),
    kind: field.enum(["transition", "layerIn", "layerOut"]),
    layer: field.string({ default: "" }),
  },
});

declare module "@toyart/core" {
  interface EventTypes {
    styleTransitionFinished: EventData<typeof StyleTransitionFinished>;
  }
}
