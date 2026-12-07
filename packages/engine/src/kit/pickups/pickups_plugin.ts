/**
 * Plugin "kitPickups" (M16 contract §5): collectibles: magnets, local collects and the
 * server-validated `PickUp` online.
 *
 * | System                | Phase    | Work                                                          |
 * | --------------------- | -------- | ------------------------------------------------------------- |
 * | `kitPickups.news`     | preTick  | applies PickUp answers and ItemPickedUp events (Frame → Tick) |
 * | `kitPickups.magnet`   | tick     | pulls collectibles toward local Player Characters             |
 * | `kitPickups.collect`  | postTick | collects touched collectibles; local respawns                 |
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { Collectible } from "../kit_components.ts";
import { ItemCollected, ItemRejected } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";
import { collectSystem } from "./collect_system.ts";
import { magnetSystem } from "./magnet_system.ts";
import { pickupNewsSystem } from "./pickup_online.ts";
import { disposePickupsRuntime } from "./pickups_state.ts";

/** Plugin "kitPickups": collectibles: magnets, local collects and the server-validated PickUp online. */
export function createPickupsPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitPickups",
    doc: "Collectibles: magnets, local collects and the server-validated PickUp online.",
    components: [Collectible],
    events: [ItemCollected, ItemRejected],
    systems: { news: pickupNewsSystem, magnet: magnetSystem, collect: collectSystem },
    setup(world) {
      return () => disposePickupsRuntime(world);
    },
  });
}
