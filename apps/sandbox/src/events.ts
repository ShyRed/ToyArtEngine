/**
 * The sandbox's Game events (§12.1 of the M01 contract).
 *
 * @module
 */

import { defineEvent, type EventData, field } from "@toyart/engine";

/** The Player started touching a prop. */
export const PropBumped = defineEvent("propBumped", {
  doc: "The Player started touching a prop.",
  fields: {
    prop: field.entity(),
    speed: field.number({
      unit: "m/s",
      doc:
        "How fast the Player was driving when it touched the prop (move Axis length × top speed).",
    }),
  },
});

declare module "@toyart/engine" {
  interface EventTypes {
    propBumped: EventData<typeof PropBumped>;
  }
}
