/**
 * The `assistTarget` Component (INP-16; M18 contract §12.6): an Entity Target Assist may aim at or
 * turn toward. Kit platformer enemies and hostile NPCs carry it by default.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Component `assistTarget`. */
export const AssistTarget = defineComponent("assistTarget", {
  doc:
    "An Assist Target: sticky aim slows the look Axis near it and auto-face turns toward the nearest one (highest weight first).",
  fields: {
    weight: field.number({
      default: 1,
      min: 0,
      max: 10,
      doc: "Priority 0..10; the highest weight wins before distance.",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    assistTarget: ComponentData<typeof AssistTarget>;
  }
}
