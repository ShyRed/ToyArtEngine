/**
 * Character events (M02 contract §4.8): emitted directly by `physics.controllers`, never capped.
 *
 * @module
 */

import { defineEvent, type EventData, field } from "@toyart/core";

/** A Character Controller touched walkable ground after being airborne. */
export const CharacterLanded = defineEvent("characterLanded", {
  doc:
    "A Character Controller touched walkable ground after being airborne (rumble, squash, dust).",
  fields: {
    entity: field.entity(),
    speed: field.number({ unit: "m/s", doc: "Downward speed just before landing (>= 0)." }),
    ground: field.entity(),
  },
});

/** A Character Controller started a jump. */
export const CharacterJumped = defineEvent("characterJumped", {
  doc: "A Character Controller started a jump.",
  fields: {
    entity: field.entity(),
    kind: field.enum(["ground", "coyote", "buffered", "air", "wall"]),
  },
});

declare module "@toyart/core" {
  interface EventTypes {
    characterLanded: EventData<typeof CharacterLanded>;
    characterJumped: EventData<typeof CharacterJumped>;
  }
}
