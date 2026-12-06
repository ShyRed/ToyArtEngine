/**
 * Plugin "kitDecals" (M16 contract §16, REN-16): the decals feature of the Gameplay Kit, whose API
 * is `spawnDecal` (`spawn_decal.ts`).
 *
 * The `decal` Component is registered by the render Plugin (so Levels can author decals without
 * the kit), and everything a decal does over time runs in the browser's lazy decal renderer: the
 * surface-conforming mesh, the per-Quality limit (`DECAL_LIMITS`, oldest first), the lifetime fade
 * and the despawn (a Frame-phase command). The same behaviour therefore applies to decals placed
 * in a Level, spawned by Game code or spawned through the kit, and headless Games keep decal
 * Entities and draw nothing (invariant 7). This Plugin adds no Systems or Resources; it exists so
 * `createKitPlugin({ features })` can name the feature like every other one.
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import type { ResolvedKitOptions } from "../kit_options.ts";

/** Plugin "kitDecals": the decals feature (see the module doc; `spawnDecal` is its API). */
export function createDecalsPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitDecals",
    doc:
      "Decals: spawnDecal places a decal Entity; the decal Component and its renderer (limits, fades, despawn) are @toyart/render's.",
  });
}
