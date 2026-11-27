/**
 * The sandbox's Game Components: Mover, Player and Prop (§12.1 of the M01 contract).
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/engine";

/** Drives an Entity on the ground plane with the `move` Axis. */
export const Mover = defineComponent("mover", {
  doc: "Moves the Entity on the ground plane with the `move` Axis.",
  fields: {
    speed: field.number({ default: 4, min: 0, max: 20, unit: "m/s", doc: "Top speed." }),
    turnRate: field.number({
      default: 12,
      min: 0,
      unit: "1/s",
      doc: "How fast it turns to face the move direction.",
    }),
  },
});

/** Tag: the Entity the local Player controls. */
export const Player = defineComponent("player", {
  doc: "Marks the Entity the local Player controls.",
  fields: {},
});

/** A toy on the board that squashes when the Player bumps it. */
export const Prop = defineComponent("prop", {
  doc: "A toy on the board that reacts when the Player bumps it.",
  fields: { touching: field.boolean({ doc: "True while the Player is within bump range." }) },
});

declare module "@toyart/engine" {
  interface ComponentTypes {
    mover: ComponentData<typeof Mover>;
    player: ComponentData<typeof Player>;
    prop: ComponentData<typeof Prop>;
  }
}
