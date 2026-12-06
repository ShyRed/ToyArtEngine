/**
 * Plugin "kitItems" (M16 contract §3.5): The kitItems Resource (always installed by createKitPlugin).
 *
 * One shared Plugin object per program (its Resources are created per World), so every feature that
 * needs it may list it in its own `plugins` and the registry keeps one copy. It holds no per-Game
 * state outside its Resources. Seeded; stream B adds its Resource and Systems.
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";

let shared: Plugin | null = null;

/** Plugin "kitItems": The kitItems Resource (always installed by createKitPlugin). The same object on every call. */
export function createItemsPlugin(): Plugin {
  shared ??= definePlugin({
    name: "kitItems",
    doc: "The kitItems Resource (always installed by createKitPlugin).",
  });
  return shared;
}
