/**
 * The `tweenFinished` event: the data form of a tween completion callback.
 *
 * @module
 */

import { defineEvent, type EventData, field } from "@toyart/core";

/** A tween completed (never emitted for repeat -1 or cancelled tweens). */
export const TweenFinished = defineEvent("tweenFinished", {
  doc: "A tween completed (never emitted for repeat -1 or cancelled tweens).",
  fields: {
    entity: field.entity(),
    id: field.integer(),
    path: field.string(),
    tag: field.string(),
  },
});

declare module "@toyart/core" {
  interface EventTypes {
    tweenFinished: EventData<typeof TweenFinished>;
  }
}
