/**
 * Event `touchTapped` (INP-16; M18 contract §12.6): a tap in a Look Zone, picked through
 * `renderer.pick`. The Gameplay Kit's Interactables treat a tap on an Interactable within range of
 * the local Player Character as `interact` on it; Games may read the event too.
 *
 * @module
 */

import { defineEvent, type EventData, field } from "@toyart/core";

/** Event `touchTapped`. */
export const TouchTapped = defineEvent("touchTapped", {
  doc:
    "A tap in a Look Zone: canvas CSS px, the picked Entity (or its pickable ancestor) and the World-space hit point.",
  fields: {
    x: field.number({ unit: "px", doc: "CSS px from the canvas' left edge." }),
    y: field.number({ unit: "px", doc: "CSS px from the canvas' top edge." }),
    entity: field.entity({ doc: "The picked Entity; null when the tap hit nothing." }),
    point: field.optional(
      field.vec3({ unit: "m", doc: "World-space hit point; absent when none." }),
    ),
  },
});

declare module "@toyart/core" {
  interface EventTypes {
    touchTapped: EventData<typeof TouchTapped>;
  }
}
