/**
 * Plugin "kitFlags" (M16 contract §3.4): The flags Resource (always installed by createKitPlugin).
 *
 * One shared Plugin object per program (its Resources are created per World), so every feature that
 * needs it may list it in its own `plugins` and the registry keeps one copy. It holds no per-Game
 * state outside its Resources. Seeded; stream B adds its Resource and Systems.
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { FlagChanged } from "../kit_events.ts";

let shared: Plugin | null = null;

/** Plugin "kitFlags": The flags Resource (always installed by createKitPlugin). The same object on every call. */
export function createFlagsPlugin(): Plugin {
  shared ??= definePlugin({
    name: "kitFlags",
    doc: "The flags Resource (always installed by createKitPlugin).",
    events: [FlagChanged],
  });
  return shared;
}
