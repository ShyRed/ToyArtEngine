/**
 * The `tweens` Component: running tweens as plain data (saved, inspected, replayed).
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";
import { EASE_NAMES } from "./easing.ts";

/** Running tweens on an Entity, fully typed from its schema (no widening). */
export const Tweens = defineComponent("tweens", {
  doc:
    "Running tweens on this Entity's numeric Component fields (plain data: saved, inspected, replayed).",
  fields: {
    list: field.list(
      field.object({
        id: field.integer({ default: 1, min: 1 }),
        path: field.string({ doc: "A NumericPath." }),
        start: field.enum(["current", "given"], {
          doc: "current: `from` is captured on the first update.",
        }),
        from: field.number(),
        target: field.enum(["absolute", "relative"], {
          doc: "relative: `to` is added to `from` when captured.",
        }),
        to: field.number(),
        duration: field.number({ min: 0, unit: "s" }),
        delay: field.number({ min: 0, unit: "s" }),
        ease: field.enum(EASE_NAMES),
        repeat: field.integer({ min: -1, doc: "Extra plays; -1 = forever." }),
        yoyo: field.boolean({ doc: "Reverse direction on each repeat." }),
        elapsed: field.number({
          min: 0,
          unit: "s",
          runtime: true,
          doc: "State: seconds played so far.",
        }),
        started: field.boolean({ runtime: true, doc: "State: `from` was captured." }),
        tag: field.string({ maxLength: 32 }),
      }),
      { maxLength: 32 },
    ),
    nextId: field.integer({
      default: 1,
      min: 1,
      runtime: true,
      doc: "State: the id the next tween gets.",
    }),
  },
});

/** One running tween. */
export type TweenData = ComponentData<typeof Tweens>["list"][number];

declare module "@toyart/core" {
  interface ComponentTypes {
    tweens: ComponentData<typeof Tweens>;
  }
}
