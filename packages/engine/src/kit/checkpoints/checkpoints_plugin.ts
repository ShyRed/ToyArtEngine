/**
 * Plugin "kitCheckpoints" (M16 contract §6): checkpoints, the respawn sequence and the screen fade.
 *
 * | System                    | Phase    | Work                                                         |
 * | ------------------------- | -------- | ------------------------------------------------------------ |
 * | `kitCheckpoints.respawn`  | tick     | `died` → respawn; advances sequences, neutral intent, fade   |
 * | `kitCheckpoints.reach`    | postTick | checkpoint sensors set `respawner.checkpoint`                |
 * | `kitCheckpoints.fallOut`  | postTick | kill plane → respawn (before `world.levelSettings`)          |
 *
 * Resource `screenFade` (§6.3): the engine's Level fade layer shows max(`level.fade`, its value).
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { Checkpoint, Respawner } from "../kit_components.ts";
import { CheckpointReached, Respawned } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";
import { checkpointSystem } from "./checkpoint_system.ts";
import { disposeRespawnState, respawnStateOf, stageTicks } from "./respawn_state.ts";
import { fallOutSystem, respawnSystem } from "./respawn_system.ts";
import { ScreenFadeResource } from "./screen_fade.ts";

/** Plugin "kitCheckpoints": checkpoints, the respawn sequence and the screen fade. */
export function createCheckpointsPlugin(options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitCheckpoints",
    doc: "Checkpoints, the respawn sequence and the screen fade.",
    components: [Checkpoint, Respawner],
    resources: [ScreenFadeResource],
    events: [CheckpointReached, Respawned],
    systems: { respawn: respawnSystem, reach: checkpointSystem, fallOut: fallOutSystem },
    setup(world) {
      const state = respawnStateOf(world);
      const fixedDelta = world.resource("time").fixedDelta;
      state.fadeOutTicks = stageTicks(options.respawn.fadeOutS, fixedDelta);
      state.holdTicks = stageTicks(options.respawn.holdS, fixedDelta);
      state.fadeInTicks = stageTicks(options.respawn.fadeInS, fixedDelta);
      state.died.attach(world);
      return () => disposeRespawnState(world);
    },
  });
}
