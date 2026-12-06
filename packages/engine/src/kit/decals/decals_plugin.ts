/**
 * Plugin "kitDecals" (M16 contract §16): Decals: spawnDecal support (the decal Component itself is registered by the render Plugin).
 *
 * Seeded with the feature's Components and events; stream E adds its Resources and Systems
 * (System names `kitDecals.<name>`).
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import type { ResolvedKitOptions } from "../kit_options.ts";

/** Plugin "kitDecals": Decals: spawnDecal support (the decal Component itself is registered by the render Plugin). */
export function createDecalsPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitDecals",
    doc:
      "Decals: spawnDecal support (the decal Component itself is registered by the render Plugin).",
  });
}
