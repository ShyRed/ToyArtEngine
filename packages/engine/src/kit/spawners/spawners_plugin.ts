/**
 * Plugin "kitSpawners" (M16 contract §11): Spawners: Prefabs at points or in an area, limits, respawn delays and waves (offline).
 *
 * Seeded with the feature's Components and events; stream B adds its Resources and Systems
 * (System names `kitSpawners.<name>`).
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { SpawnedBy, Spawner } from "../kit_components.ts";
import { Spawned, WaveStarted } from "../kit_events.ts";
import type { ResolvedKitOptions } from "../kit_options.ts";

/** Plugin "kitSpawners": Spawners: Prefabs at points or in an area, limits, respawn delays and waves (offline). */
export function createSpawnersPlugin(_options: ResolvedKitOptions): Plugin {
  return definePlugin({
    name: "kitSpawners",
    doc: "Spawners: Prefabs at points or in an area, limits, respawn delays and waves (offline).",
    components: [Spawner, SpawnedBy],
    events: [Spawned, WaveStarted],
  });
}
