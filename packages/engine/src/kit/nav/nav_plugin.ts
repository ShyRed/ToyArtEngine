/**
 * Plugin "kitNav" (M16 contract §10.3): The navMap Resource, filled from the walkable Critical Data of game.critical.
 *
 * Seeded with the feature's Components and events; stream B adds its Resources and Systems
 * (System names `kitNav.<name>`).
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import type { ResolvedKitOptions } from "../kit_options.ts";

/** Plugin "kitNav": The navMap Resource, filled from the walkable Critical Data of game.critical. */
export function createNavPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitNav",
    doc: "The navMap Resource, filled from the walkable Critical Data of game.critical.",
  });
}
