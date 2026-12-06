/**
 * Plugin "kitSpawners" (M16 contract §11): Spawners spawn Prefabs at points or in an area, with
 * limits, respawn delays and waves. Offline `kitSpawners.run` (tick) runs the shared
 * `spawnSchedule`; online the server spawns transient networked Entities instead.
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { SpawnedBy, Spawner } from "../kit_components.ts";
import { Spawned, WaveStarted } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";
import { createSpawnerSystem } from "./spawner_system.ts";

/** Plugin "kitSpawners": Spawners: Prefabs at points or in an area, limits, respawn delays and waves (offline). */
export function createSpawnersPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitSpawners",
    doc: "Spawners: Prefabs at points or in an area, limits, respawn delays and waves (offline).",
    components: [Spawner, SpawnedBy],
    events: [Spawned, WaveStarted],
    systems: { run: createSpawnerSystem() },
  });
}
