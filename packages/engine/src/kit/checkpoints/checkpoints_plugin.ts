/**
 * Plugin "kitCheckpoints" (M16 contract §6): Checkpoints, the respawn sequence and the screen fade.
 *
 * Seeded with the feature's Components and events; stream A adds its Resources and Systems
 * (System names `kitCheckpoints.<name>`).
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { Checkpoint, Respawner } from "../kit_components.ts";
import { CheckpointReached, Respawned } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";

/** Plugin "kitCheckpoints": Checkpoints, the respawn sequence and the screen fade. */
export function createCheckpointsPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitCheckpoints",
    doc: "Checkpoints, the respawn sequence and the screen fade.",
    components: [Checkpoint, Respawner],
    events: [CheckpointReached, Respawned],
  });
}
