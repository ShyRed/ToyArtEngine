/**
 * The `playerInput` marker Component (M02 contract §10.2): a Character Controller driven by this
 * Game's Actions (the local Player). `engine.playerIntent` fills its `characterIntent` every Tick;
 * NPCs and scripted characters have no `playerInput` and write `characterIntent` directly.
 *
 * @module
 */

import { type ComponentData, defineComponent } from "@toyart/core";

/** Marks a Character Controller driven by this Game's Actions (the local Player). */
export const PlayerInput = defineComponent("playerInput", {
  doc:
    "Marks a Character Controller driven by this Game's Actions (the local Player). engine.playerIntent fills its characterIntent every Tick.",
  fields: {},
});

declare module "@toyart/core" {
  interface ComponentTypes {
    playerInput: ComponentData<typeof PlayerInput>;
  }
}
