/**
 * The sandbox's multiplayer sample (M09 contract §16.1 D): `toyBadge`, a Game-defined Component
 * with no C# type that replicates as an opaque blob (`multiplayer.replicate` in
 * `toyart.project.ts`). Set it on the Player Character from the browser console or automation,
 * `toyart.set(id, "toyBadge", { label: "red", hue: 10 })`, and every other client's Remote Copy of
 * that Player Character gets the same value.
 *
 * It is a visual Component (outside the State Hash), so registering it leaves the sandbox's Input
 * Recordings valid.
 *
 * @module
 */

import { type ComponentData, defineComponent, definePlugin, field } from "@toyart/engine";
import { NetPatrol, netPatrol } from "./net_patrol.ts";

/** A small name tag on a Player Character, replicated to the other clients of the Room. */
export const ToyBadge = defineComponent("toyBadge", {
  doc:
    "A name tag on a Player Character (label and hue); replicated to the other clients of the Room as an opaque blob.",
  visual: true,
  fields: {
    label: field.string({ maxLength: 16, doc: "The tag's text." }),
    hue: field.number({ min: 0, max: 360, unit: "deg", doc: "The tag's color hue." }),
  },
});

declare module "@toyart/engine" {
  interface ComponentTypes {
    toyBadge: ComponentData<typeof ToyBadge>;
  }
}

/**
 * Plugin "sandboxMultiplayer": the replicated sample Component `toyBadge` (M09) and the patrol bot
 * of `level.net-yard` (`netPatrol`, M10).
 */
export const sandboxMultiplayer = definePlugin({
  name: "sandboxMultiplayer",
  doc:
    "The sandbox's replicated sample Component toyBadge (M09) and the net-yard patrol bot (M10).",
  components: [ToyBadge, NetPatrol],
  systems: { netPatrol },
});
