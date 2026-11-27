/**
 * The sandbox's `hello` Plugin: Components, the `board` Resource, the `propBumped` event and the
 * Systems of the M01 vertical slice (§12.3 of the M01 contract).
 *
 * @module
 */

import { definePlugin, defineResource, type ResourceData } from "@toyart/engine";
import { Mover, Player, Prop } from "./components.ts";
import { PropBumped } from "./events.ts";
import { bump, hop, move, squashOnBump } from "./systems.ts";

/** Resource "board": live counts for the HUD and for tests. */
export const Board = defineResource("board", {
  doc: "Live statistics about the board.",
  create: () => ({ props: 0 }),
});

declare module "@toyart/engine" {
  interface ResourceTypes {
    board: ResourceData<typeof Board>;
  }
}

/** Plugin "hello": drive a toy around a table-top board. */
export const hello = definePlugin({
  name: "hello",
  doc: "M01 vertical slice: drive a toy around a table-top board.",
  components: [Mover, Player, Prop],
  resources: [Board],
  events: [PropBumped],
  systems: { move, bump, squashOnBump, hop },
  setup(world, { log }) {
    const board = world.resource("board");
    const props = world.query({ with: ["transform", "prop"], without: ["hidden"] });
    // Also called right away for props that already exist.
    const offAdded = props.onEntityAdded((prop) => {
      board.props++;
      // Log copied numbers: a live Component object would show its later values.
      const at = prop.transform.position;
      log.debug("prop added", { id: prop.id, x: at.x, z: at.z });
    });
    // Data is still readable here, even on despawn.
    const offRemoved = props.onEntityRemoved((prop) => {
      board.props--;
      log.debug("prop removed", { id: prop.id });
    });
    return () => {
      offAdded();
      offRemoved();
    };
  },
});
