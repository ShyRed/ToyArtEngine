/**
 * The authored replication Components (M10 contract §5.1, §12.3, ADR 0074): `networked` marks a
 * Level or Prefab Entity the server binds to a Net Id by Stable ID; `editPlaced` marks Entities an
 * Edit Layer op placed. Both are registered by the `netSchema` Plugin, which every Game has, online
 * or not, so Level documents validate and the engine catalog lists them.
 *
 * Offline `networked` changes nothing: the Entity simulates like any other (invariant 7).
 *
 * @module
 */

import {
  type ComponentData,
  defineComponent,
  definePlugin,
  field,
  type Plugin,
} from "@toyart/core";

/** Who simulates a networked Entity: a Player (the lowest-RTT one, `delegated`) or the server. */
export type NetworkedSimulation = "delegated" | "server";

/** "networked": the server binds this Level or Prefab Entity by Stable ID (NET-27). */
export const Networked = defineComponent("networked", {
  doc:
    "A networked Level Entity: the server binds it to a Net Id by Stable ID and picks its Owner (delegated: the lowest-RTT Player; server: dormant on the server). Offline it simulates like any other Entity.",
  authored: true,
  persist: true,
  version: 1,
  fields: {
    simulation: field.enum(["delegated", "server"], {
      doc:
        '"delegated": a Player simulates it (the lowest RTT); "server": nobody until a Rule Handler assigns it.',
    }),
    transferable: field.boolean({
      doc: "Players may request ownership (grab, carry, throw).",
    }),
    persist: field.boolean({
      doc: "Its state (transform and blobs) is saved with the Game World.",
    }),
  },
});

/** "editPlaced": marker on Entities an Edit Layer `place` op created (M10 §12.3). */
export const EditPlaced = defineComponent("editPlaced", {
  doc:
    "Marker: placed by an Edit Layer op of the Room's Game World; despawned when a full EditOps message replaces the Layer.",
  authored: false,
  persist: false,
  fields: {},
});

/** Plugin "netSchema": the authored replication Components, registered in every Game (online or not). */
export const netSchemaPlugin: Plugin = definePlugin({
  name: "netSchema",
  doc:
    "The replication Components a Level or Prefab may carry (networked) and the Edit Layer marker (editPlaced); no Systems.",
  components: [Networked, EditPlaced],
});

declare module "@toyart/core" {
  interface ComponentTypes {
    networked: ComponentData<typeof Networked>;
    editPlaced: ComponentData<typeof EditPlaced>;
  }
}
