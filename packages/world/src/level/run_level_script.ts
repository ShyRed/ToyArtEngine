/**
 * Running the current Level's Level Script on demand (M08 §13.3): the editor loads its Edit State
 * without the script (`loadLevel(..., { script: false })`) and runs it when a Test Run starts.
 *
 * @module
 */

import { coreErrors, type EntityId, type World } from "@toyart/core";
import { LevelControlState } from "./level_control_state.ts";
import { levelContext } from "./load_level.ts";
import { moveToSpawnPoint } from "./spawn_points.ts";

/**
 * Runs the current Level's Level Script once now (what loadLevel does at load): a document's
 * `script` (from `levelScripts`, TAE7303 when unknown) or a code Level's `setup`, with the Level's
 * seeded random and the Spawn Point it was loaded at. Entities with `atSpawnPoint` that the script
 * spawns are placed at that Spawn Point, as at load; Entities that existed before keep their place.
 * Outside phases only (TAE1110). Does nothing before the first Level and for Levels without a
 * script.
 */
export function runLevelScript(world: World): void {
  if (world.phase !== null) {
    throw coreErrors.calledInsidePhase({ method: "runLevelScript()", phase: world.phase });
  }
  const control = world.resource("level");
  if (!(control instanceof LevelControlState) || control.current === null) return;
  const spawnPoint = control.currentSpawnPoint;
  const context = levelContext(world, control.current, spawnPoint);
  const before = new Set<EntityId>(world.entities.map((entity) => entity.id));
  const code = control.currentDefinition;
  if (code !== null) {
    if (code.setup === undefined) return;
    code.setup(world, context);
  } else {
    const scriptName = control.resolvedLevel?.scriptName ?? null;
    if (scriptName === null) return;
    world.resource("levelScripts").get(scriptName)(world, context);
  }
  for (const entity of world.entities) {
    if (entity.atSpawnPoint !== undefined && !before.has(entity.id)) {
      moveToSpawnPoint(world, entity.id, spawnPoint);
    }
  }
}
