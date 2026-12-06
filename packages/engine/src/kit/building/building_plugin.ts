/**
 * Plugin "kitBuilding" (M16 contract §14): Build Mode support (createBuildMode works with or without this Plugin).
 *
 * Seeded with the feature's Components and events; stream B adds its Resources and Systems
 * (System names `kitBuilding.<name>`).
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import type { ResolvedKitOptions } from "../kit_options.ts";

/** Plugin "kitBuilding": Build Mode support (createBuildMode works with or without this Plugin). */
export function createBuildingPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitBuilding",
    doc: "Build Mode support (createBuildMode works with or without this Plugin).",
  });
}
