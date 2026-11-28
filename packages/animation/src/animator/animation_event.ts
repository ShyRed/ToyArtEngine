/**
 * `animationEvent` (ANI-06, M04 §13.4): a clip-time event (footstep, attack frame) for sound and
 * visual effects. Visual consumers only: gameplay never reads it (D11).
 *
 * @module
 */

import { defineEvent, type EventData, field } from "@toyart/core";

/** "animationEvent": a clip-time event (footstep, attack frame) for SFX/VFX; visual consumers only. */
export const AnimationEvent = defineEvent("animationEvent", {
  doc:
    "A named moment in an animation clip (footstep, attack frame), for sound and visual effects.",
  fields: {
    entity: field.entity(),
    name: field.string({ maxLength: 32 }),
    clip: field.string({ maxLength: 48 }),
    layer: field.integer({ min: 0, max: 3 }),
  },
});

declare module "@toyart/core" {
  interface EventTypes {
    animationEvent: EventData<typeof AnimationEvent>;
  }
}
