/**
 * Plugin "world" (M04 §14.1): the world Components (`spawnPoint`, `atSpawnPoint`, `levelPortal`,
 * `prefabInstance`, `persistence`), the Resources `level`, `levelScripts`, `prefabs` and
 * `spatialIndex` (M10 §7.2), the `levelFellOut` event, the Systems `world.levelSettings` (Level
 * settings v3, M08 §13.1) and `world.spatialIndex`, and
 * the document formats `level`, `prefab` and `worldDump` (registered on the `assets` Resource).
 *
 * Physics, render and the Perspective are reached by Resource name, never imported.
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { AtSpawnPoint } from "./components/at_spawn_point.ts";
import { LevelPortal } from "./components/level_portal.ts";
import { Persistence } from "./components/persistence.ts";
import { PrefabInstance } from "./components/prefab_instance.ts";
import { SpawnPoint } from "./components/spawn_point.ts";
import { worldDumpFormat } from "./entities/world_dump.ts";
import {
  createLateTickBoundaryScheduler,
  createLevelControlResource,
  type TickBoundaryScheduler,
} from "./level/level_control.ts";
import { levelFormat } from "./level/level_format.ts";
import { LevelFellOut } from "./level/level_events.ts";
import { levelSettingsSystem } from "./level/level_settings_runtime.ts";
import { createLevelScriptsResource, type LevelScript } from "./level/level_scripts.ts";
import { prefabFormat } from "./prefabs/prefab_format.ts";
import { PrefabsResource } from "./prefabs/prefab_library.ts";
import { SpatialIndexResource, spatialIndexSystem } from "./spatial/spatial_index_system.ts";

/** Options of {@link createWorldPlugin}; createGame passes its wiring and the Level Scripts. */
export interface WorldPluginOptions {
  /**
   * Level requests queue here (the Simulation's afterTick, attached by createGame after creation).
   * Default: a scheduler that is never attached (requests throw TAE7310).
   */
  readonly tickBoundary?: TickBoundaryScheduler;
  /** Runs after every Level load (the renderer prewarm, M03 §11.4). */
  readonly onLevelLoaded?: () => void;
  /** Level Scripts registered at creation, in order (project's, then createGame's); duplicates throw TAE7303. */
  readonly levelScripts?: readonly Readonly<Record<string, LevelScript>>[];
}

/** Plugin "world" for one Game. */
export function createWorldPlugin(options: WorldPluginOptions = {}): Plugin {
  return definePlugin({
    name: "world",
    doc:
      "Levels, Level Scripts, Prefabs, Spawn Points and portals, persistence flags, World dumps and the Level/Prefab document formats.",
    components: [SpawnPoint, AtSpawnPoint, LevelPortal, PrefabInstance, Persistence],
    events: [LevelFellOut],
    systems: { levelSettings: levelSettingsSystem, spatialIndex: spatialIndexSystem },
    resources: [
      createLevelControlResource(
        options.tickBoundary ?? createLateTickBoundaryScheduler(),
        options.onLevelLoaded,
      ),
      createLevelScriptsResource(options.levelScripts),
      PrefabsResource,
      SpatialIndexResource,
    ],
    setup(world) {
      const formats = world.resource("assets").formats;
      formats.register(levelFormat);
      formats.register(prefabFormat);
      formats.register(worldDumpFormat);
    },
  });
}
