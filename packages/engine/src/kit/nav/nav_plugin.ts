/**
 * Plugin "kitNav" (M16 contract §10.3): the `navMap` Resource, filled from the walkable Critical
 * Data of `game.critical` by `kitNav.feed` (preTick, so NPCs search the current grids in the Tick).
 *
 * @module
 */

import { definePlugin, defineResource, defineSystem, type Plugin, type World } from "@toyart/core";
import type { NavMap } from "@toyart/world";
import { linkedGame } from "../../game_link.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";
import {
  createNavFeedState,
  createNavMapValue,
  feedNavMap,
  type NavFeedState,
} from "./nav_map_resource.ts";

/** Resource "navMap". */
export const NavMapResource = defineResource("navMap", {
  doc:
    "The walkable grids NPC pathfinding searches: every Chunk with Walkable Data (by Chunk Key) plus the Game's own grids (M16 §10.3).",
  create: (): NavMap => createNavMapValue(),
});

/** Plugin "kitNav": the navMap Resource, filled from the walkable Critical Data of game.critical. */
export function createNavPlugin(_options: ResolvedKitOptions): Plugin {
  const states = new WeakMap<World, NavFeedState>();
  const feed = defineSystem({
    phase: "preTick",
    doc: "Adds and removes Chunk grids of the navMap Resource as Walkable Data arrives and goes.",
    run(world) {
      const game = linkedGame(world);
      if (game === null) return;
      let state = states.get(world);
      if (state === undefined) states.set(world, state = createNavFeedState());
      feedNavMap(world, game, state);
    },
  });
  return definePlugin({
    name: "kitNav",
    doc: "The navMap Resource, filled from the walkable Critical Data of game.critical.",
    resources: [NavMapResource],
    systems: { feed },
  });
}
