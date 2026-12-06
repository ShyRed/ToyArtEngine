/**
 * Plugin "kitPickups" (M16 contract §5): Collectibles: magnets, local collects and the server-validated PickUp online.
 *
 * Seeded with the feature's Components and events; stream A adds its Resources and Systems
 * (System names `kitPickups.<name>`).
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { Collectible } from "../kit_components.ts";
import { ItemCollected, ItemRejected } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";

/** Plugin "kitPickups": Collectibles: magnets, local collects and the server-validated PickUp online. */
export function createPickupsPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitPickups",
    doc: "Collectibles: magnets, local collects and the server-validated PickUp online.",
    components: [Collectible],
    events: [ItemCollected, ItemRejected],
  });
}
