/**
 * Plugin "engine" (M02 contract §10.1, §10.2): Components `playerInput` and `cameraZone`, Resource
 * `level`, the glue Systems `engine.cameraControl`, `engine.playerIntent`, `engine.cameraZones` and
 * `engine.feelTriggers` (M03 §12.4),
 * plus the browser overlay System `createGame` adds. Its setup binds the late-bound camera-physics
 * seam to the World; its disposer unbinds it.
 *
 * Internal module: `createGame` builds one per Game, tests build one to reach the wiring.
 *
 * @module
 */

import { type AnySystemDefinition, definePlugin, type Plugin } from "@toyart/core";
import { defaultPhysicsOptions } from "@toyart/physics";
import type { GameOptionsBase } from "./game_options.ts";
import { cameraControlSystem } from "./glue/camera_control_system.ts";
import { type CameraPhysicsSeam, createCameraPhysicsSeam } from "./glue/camera_physics_seam.ts";
import { CameraZone, createCameraZonesSystem } from "./glue/camera_zones.ts";
import { feelTriggersSystem } from "./glue/feel_triggers_system.ts";
import { playerIntentSystem } from "./glue/player_intent_system.ts";
import {
  createLateTickBoundaryScheduler,
  createLevelControlResource,
  type LateTickBoundaryScheduler,
} from "./level_control.ts";
import { createLevelPrewarm, type LevelPrewarm } from "./level_prewarm.ts";
import { PlayerInput } from "./player_input.ts";

const ENGINE_PLUGIN_DOC =
  "Engine wiring: playerInput, Camera Zones, Level requests, the glue between Actions, cameras and Character Controllers, and the debug overlay (browser Games).";

/** What one Game's engine Plugin is wired to; created before the Simulation (and the World) exists. */
export interface EngineWiring {
  /** Passed to createRenderPlugin; bound to the World in the Plugin's setup, unbound by its disposer. */
  readonly cameraPhysics: CameraPhysicsSeam;
  /** Level requests queue here; createGame attaches the Simulation (its afterTick) once it exists. */
  readonly tickBoundary: LateTickBoundaryScheduler;
  /** Renderer prewarm after Level loads (M03 §11.4); the browser handle attaches the renderer. */
  readonly prewarm: LevelPrewarm;
}

/** The seam (blocking layers from `options.physics`) and the late Tick-boundary scheduler of one Game. */
export function createEngineWiring(options: GameOptionsBase): EngineWiring {
  return {
    cameraPhysics: createCameraPhysicsSeam(
      options.physics?.cameraBlockingLayers ?? defaultPhysicsOptions.cameraBlockingLayers,
    ),
    tickBoundary: createLateTickBoundaryScheduler(),
    prewarm: createLevelPrewarm(),
  };
}

/** Plugin "engine" for one Game, with `extraSystems` (the browser overlay) after the glue Systems. */
export function createEnginePlugin(
  wiring: EngineWiring,
  extraSystems: Readonly<Record<string, AnySystemDefinition>> = {},
): Plugin {
  return definePlugin({
    name: "engine",
    doc: ENGINE_PLUGIN_DOC,
    components: [PlayerInput, CameraZone],
    resources: [createLevelControlResource(wiring.tickBoundary, wiring.prewarm.levelLoaded)],
    systems: {
      cameraControl: cameraControlSystem,
      playerIntent: playerIntentSystem,
      cameraZones: createCameraZonesSystem(),
      feelTriggers: feelTriggersSystem,
      ...extraSystems,
    },
    setup(world) {
      wiring.cameraPhysics.bind(world);
      return () => wiring.cameraPhysics.unbind();
    },
  });
}
