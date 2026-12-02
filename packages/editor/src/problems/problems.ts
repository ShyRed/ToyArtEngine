/**
 * The Problems panel's checks (EDT-22, M08 §17): what is wrong with the Edit State right now.
 *
 * Pure: reads the World, the registry, the Asset registry and the Level settings, returns a list.
 * The panel reruns it after each command (debounced {@link PROBLEMS_DEBOUNCE_MS}).
 *
 * @module
 */

import type { AssetRegistry } from "@toyart/assets";
import {
  type Entity,
  type EntityId,
  type RegistryView,
  validateData,
  type Vec3,
  type World,
} from "@toyart/core";
import type { LevelSettings } from "@toyart/world";
import { findReferences, unknownKeys } from "./field_walk.ts";
import { levelRecipeProblems } from "../generation/level_recipe_problems.ts";

/** Delay between the last command and the next collection (TUNED). */
export const PROBLEMS_DEBOUNCE_MS = 250;

/** One problem of the Edit State. */
export interface EditorProblem {
  /** "TAE7004" */
  readonly code: string;
  readonly severity: "error" | "warning";
  readonly message: string;
  /** Stable ID to jump to, when the problem belongs to an Entity. */
  readonly uid?: string;
  readonly component?: string;
  readonly path?: string;
}

/** The spawn point name a Level uses when its settings name none. */
const DEFAULT_SPAWN_POINT = "default";

/** Collects the problems of the Edit State: errors first, then warnings, each in Entity order. */
export function collectProblems(
  world: World,
  registry: RegistryView,
  assets: Pick<AssetRegistry, "has">,
  settings: LevelSettings,
): readonly EditorProblem[] {
  const problems: EditorProblem[] = [];
  const stableIds = world.resource("stableIds");
  for (const entity of world.entities) {
    checkEntity(
      entity,
      registry,
      assets,
      (uid) => stableIds.get(uid) !== undefined,
      world,
      problems,
    );
  }
  checkSpawnPoints(world, settings, problems);
  problems.push(...levelRecipeProblems(world, settings)); // TAE7918, TAE7919 (M12 §14)
  return [
    ...problems.filter((problem) => problem.severity === "error"),
    ...problems.filter((problem) => problem.severity === "warning"),
  ];
}

/** Component data checks of one Entity. */
function checkEntity(
  entity: Entity,
  registry: RegistryView,
  assets: Pick<AssetRegistry, "has">,
  liveUid: (uid: string) => boolean,
  world: World,
  problems: EditorProblem[],
): void {
  const uid = entity.uid?.value;
  const at = uid === undefined ? {} : { uid };
  const label = uid === undefined ? `Entity ${entity.id}` : `"${uid}"`;
  for (const [name, data] of Object.entries(entity)) {
    if (name === "id") continue;
    const component = registry.component(name);
    if (component === undefined || !component.authored) continue;
    const removed = unknownKeys(component.fields, data);
    for (const problem of validateData(component.fields, data)) {
      if (removed.includes(problem.path)) continue; // reported as TAE9607 below
      problems.push({
        code: "TAE1003",
        severity: "error",
        message: `${label} ${name}.${problem.path}: ${problem.message}`,
        ...at,
        component: name,
        path: problem.path,
      });
    }
    for (const reference of findReferences(component.fields, data)) {
      const missing = reference.kind === "assetId"
        ? !assets.has(String(reference.value))
        : reference.kind === "stableId"
        ? !liveUid(String(reference.value))
        : world.get(reference.value as EntityId) === undefined;
      if (!missing) continue;
      const asset = reference.kind === "assetId";
      problems.push({
        code: asset ? "TAE7004" : "TAE7206",
        severity: "error",
        message: asset
          ? `${label} ${name}.${reference.path}: missing Asset "${reference.value}".`
          : `${label} ${name}.${reference.path}: no Entity "${reference.value}" in this Level.`,
        ...at,
        component: name,
        path: reference.path,
      });
    }
    for (const path of removed) {
      problems.push({
        code: "TAE9607",
        severity: "warning",
        message:
          `${label} ${name}.${path}: the field no longer exists (removed by a hot reload); it is dropped on save.`,
        ...at,
        component: name,
        path,
      });
    }
  }
}

/** TAE9609 (no default spawn point) and TAE9610 (a spawn point below the kill plane or out of bounds). */
function checkSpawnPoints(
  world: World,
  settings: LevelSettings,
  problems: EditorProblem[],
): void {
  const wanted = settings.spawnPoint ?? DEFAULT_SPAWN_POINT;
  let found = false;
  for (const entity of world.entities) {
    const spawn = entity.spawnPoint;
    if (spawn === undefined) continue;
    if (spawn.name === wanted) found = true;
    const position = entity.transform?.position;
    if (position === undefined) continue;
    const reason = outsideReason(position, settings);
    if (reason === null) continue;
    const uid = entity.uid?.value;
    problems.push({
      code: "TAE9610",
      severity: "warning",
      message: `Spawn point "${spawn.name}" ${reason}.`,
      ...(uid === undefined ? {} : { uid }),
      component: "transform",
      path: "position",
    });
  }
  if (!found) {
    problems.unshift({
      code: "TAE9609",
      severity: "warning",
      message:
        `No spawn point named "${wanted}": add an Entity with spawnPoint.name "${wanted}" or change the Level's spawnPoint setting.`,
    });
  }
}

/** Why a spawn point position is outside the Level, or null when it is inside. */
function outsideReason(position: Vec3, settings: LevelSettings): string | null {
  if (settings.killPlaneY !== undefined && position.y < settings.killPlaneY) {
    return `lies below the kill plane (y ${position.y} < ${settings.killPlaneY})`;
  }
  const bounds = settings.bounds;
  if (bounds === undefined) return null;
  for (const axis of ["x", "y", "z"] as const) {
    if (position[axis] < bounds.min[axis] || position[axis] > bounds.max[axis]) {
      return `lies outside the Level bounds on ${axis.toUpperCase()}`;
    }
  }
  return null;
}
