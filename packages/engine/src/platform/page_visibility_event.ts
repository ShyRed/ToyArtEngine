/**
 * Event `pageVisibilityChanged` (CORE-17; M18 contract §6): the page became hidden or visible.
 * Fires online and offline; offline Games also hold Ticks while hidden (`platform.autoPause`).
 *
 * @module
 */

import { defineEvent, type EventData, field } from "@toyart/core";

/** Event `pageVisibilityChanged`. */
export const PageVisibilityChanged = defineEvent("pageVisibilityChanged", {
  doc: "The page became hidden or visible (document.visibilityState).",
  fields: { visible: field.boolean({ doc: "True when the page is visible again." }) },
});

declare module "@toyart/core" {
  interface EventTypes {
    pageVisibilityChanged: EventData<typeof PageVisibilityChanged>;
  }
}
