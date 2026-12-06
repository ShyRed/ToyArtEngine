/**
 * The `playerInput` Component (M02 contract §10.2; version 2 in M20 §9.1): a Character Controller
 * driven by Local Player `slot`. `engine.playerIntent` fills its `characterIntent` every Tick from
 * that Player's Input; NPCs and scripted characters have no `playerInput` and write
 * `characterIntent` directly. Version 1 (no fields) migrates to slot 0.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Marks a Player Character driven by Local Player `slot`. */
export const PlayerInput = defineComponent("playerInput", {
  doc:
    "Marks a Player Character driven by Local Player slot. engine.playerIntent fills its characterIntent every Tick from that Player's Input.",
  version: 2,
  migrations: [{
    from: 1,
    doc: "Adds slot (default 0: the primary Local Player, as in version 1); absent means 0.",
    // Leaves slot absent (the default 0) so a Prefab patch keeps inheriting (rule R4).
    migrate: (data) => data,
  }],
  fields: {
    slot: field.integer({
      default: 0,
      min: 0,
      max: 3,
      doc: "The Local Player slot (0–3) whose Input drives this Character.",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    playerInput: ComponentData<typeof PlayerInput>;
  }
}
