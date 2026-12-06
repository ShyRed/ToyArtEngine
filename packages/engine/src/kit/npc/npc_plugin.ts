/**
 * Plugin "kitNpc" (M16 contract §9): NPC state machines, steering and path following.
 *
 * Seeded with the feature's Components and events; stream B adds its Resources and Systems
 * (System names `kitNpc.<name>`).
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { NpcBrain, PathFollower } from "../kit_components.ts";
import { NpcStateChanged } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";

/** Plugin "kitNpc": NPC state machines, steering and path following. */
export function createNpcPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitNpc",
    doc: "NPC state machines, steering and path following.",
    components: [NpcBrain, PathFollower],
    events: [NpcStateChanged],
  });
}
