/**
 * Plugin "kitNpc" (M16 contract §9): NPC state machines (`npcBrain`), steering and path following
 * over the `navMap` Resource (`kitNav`). System `kitNpc.brain` (tick, before the physics step:
 * it reads the positions of the last Tick's writeback).
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { NpcBrain, PathFollower } from "../kit_components.ts";
import { NpcStateChanged } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";
import { createNpcBrainSystem } from "./npc_brain_system.ts";

/** Plugin "kitNpc": NPC state machines, steering and path following. */
export function createNpcPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitNpc",
    doc: "NPC state machines, steering and path following.",
    components: [NpcBrain, PathFollower],
    events: [NpcStateChanged],
    systems: { brain: createNpcBrainSystem() },
  });
}
