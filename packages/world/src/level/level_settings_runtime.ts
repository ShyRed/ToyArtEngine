/**
 * The runtime of Level settings v3 (M08 §13.1): the postTick System `world.levelSettings`.
 *
 * - `bounds`: copied into every camera that has no `bounds` of its own.
 * - `killPlaneY`: an Entity with `atSpawnPoint` whose `transform.position.y` is below it is moved
 *   to the Level's spawn point and `levelFellOut` is emitted (physics bodies follow when a reader
 *   teleports them; world does not import physics).
 * - `cameraRig`: written into every camera whose `rig` is "auto", so the Perspective-based choice
 *   no longer applies.
 *
 * What the System wrote into cameras is undone when the Level (its document) changes, so a camera
 * that outlives the Level gets "auto" and no bounds back. With no settings the System does nothing
 * and allocates nothing.
 *
 * @module
 */

import {
  type ComponentName,
  defineSystem,
  type EntityId,
  type Query,
  type SystemEvents,
  type World,
} from "@toyart/core";
import { AtSpawnPoint } from "../components/at_spawn_point.ts";
import { LevelControlState } from "./level_control_state.ts";
import type { LevelDocument, LevelSettings } from "./level_document.ts";
import { moveToSpawnPoint } from "./spawn_points.ts";
import type {} from "./level_events.ts";

/** The part of render's `camera` Component this System reads and writes (world does not import render). */
interface CameraData {
  rig: string;
  bounds?: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
}

/** What the System changed in cameras for the current Level document. */
interface CameraOverrides {
  /** The document the overrides belong to (null before the first Level). */
  document: Readonly<LevelDocument> | null;
  /** Cameras whose `rig` was "auto" and got `settings.cameraRig`. */
  readonly rigs: Set<EntityId>;
  /** Cameras that had no `bounds` and got `settings.bounds`. */
  readonly bounds: Set<EntityId>;
  /** `camera` query, or null in a Game without the camera Component. */
  readonly cameras: Query<ComponentName> | null;
}

/** One record per World: the System definition is module-level and shared between Games. */
const overridesByWorld = new WeakMap<World, CameraOverrides>();

/** The `world.levelSettings` System (registered by the world Plugin under the key `levelSettings`). */
export const levelSettingsSystem = defineSystem({
  phase: "postTick",
  doc:
    "Applies the current Level's settings: kill plane (back to the spawn point, levelFellOut), camera bounds and the cameraRig used for rig auto.",
  // After physics wrote this Tick's poses, before children follow their parents.
  after: ["physicsWriteback"],
  before: ["core.hierarchy"],
  queries: { fallers: { with: [AtSpawnPoint.name as ComponentName, "transform"] } },
  run(world, ctx) {
    const control = world.resource("level");
    const document = control.document;
    const overrides = overridesOf(world);
    if (overrides.document !== document) {
      undoCameraOverrides(world, overrides);
      overrides.document = document;
    }
    const settings = document?.settings;
    if (settings === undefined) return;
    applyCameraSettings(world, settings, overrides);
    if (settings.killPlaneY !== undefined) {
      const spawnPoint = control instanceof LevelControlState
        ? control.currentSpawnPoint
        : settings.spawnPoint ?? "default";
      applyKillPlane(world, ctx.queries.fallers, settings.killPlaneY, spawnPoint, ctx.events);
    }
  },
});

/** The World's override record, created on first use. */
function overridesOf(world: World): CameraOverrides {
  let overrides = overridesByWorld.get(world);
  if (overrides === undefined) {
    const hasCamera = world.registry.component("camera") !== undefined;
    overrides = {
      document: null,
      rigs: new Set(),
      bounds: new Set(),
      cameras: hasCamera ? world.query({ with: ["camera" as ComponentName] }) : null,
    };
    overridesByWorld.set(world, overrides);
  }
  return overrides;
}

/** `cameraRig` into cameras with rig "auto", `bounds` into cameras without bounds. */
function applyCameraSettings(
  world: World,
  settings: LevelSettings,
  overrides: CameraOverrides,
): void {
  const cameras = overrides.cameras;
  if (cameras === null || (settings.cameraRig === undefined && settings.bounds === undefined)) {
    return;
  }
  const list = cameras.entities;
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    const camera = cameraOf(world, entity.id);
    if (camera === undefined) continue;
    if (settings.cameraRig !== undefined && camera.rig === "auto") {
      camera.rig = settings.cameraRig;
      overrides.rigs.add(entity.id);
    }
    const bounds = settings.bounds;
    if (bounds !== undefined && camera.bounds === undefined) {
      camera.bounds = { min: { ...bounds.min }, max: { ...bounds.max } };
      overrides.bounds.add(entity.id);
    }
  }
}

/** Gives cameras back their "auto" rig and empty bounds after the Level changed. */
function undoCameraOverrides(world: World, overrides: CameraOverrides): void {
  for (const id of overrides.rigs) {
    const camera = cameraOf(world, id);
    if (camera !== undefined) camera.rig = "auto";
  }
  for (const id of overrides.bounds) {
    const camera = cameraOf(world, id);
    if (camera !== undefined) delete camera.bounds;
  }
  overrides.rigs.clear();
  overrides.bounds.clear();
}

/** Moves fallen `atSpawnPoint` Entities to the spawn point and emits `levelFellOut`. */
function applyKillPlane(
  world: World,
  fallers: Query<ComponentName>,
  killPlaneY: number,
  spawnPoint: string,
  events: SystemEvents<never>,
): void {
  const list = fallers.entities;
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    const transform = entity.transform;
    if (transform === undefined || !(transform.position.y < killPlaneY)) continue;
    if (moveToSpawnPoint(world, entity.id, spawnPoint)) {
      events.emit("levelFellOut", { entity: entity.id, spawnPoint });
    }
  }
}

/** The live `camera` data of an Entity, or undefined. */
function cameraOf(world: World, id: EntityId): CameraData | undefined {
  const entity = world.get(id) as unknown as { camera?: CameraData } | undefined;
  return entity?.camera;
}
