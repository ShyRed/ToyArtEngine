/**
 * Loading a Level (moved from `@toyart/engine` in M04; M04 §6.5 extends M03 §11.4).
 *
 * `loadLevelNow` is the one internal path every Level load takes (through `loadLevel` in
 * `level_control.ts`): `game.loadLevel`, the first Level of `start()` and `level.request` (at a
 * Tick boundary). Its steps are fixed by §10.3 of
 * docs/architecture/m02-runtime-api.md.
 *
 * @module
 */

import {
  coreErrors,
  createData,
  type DeepPartial,
  deriveSeed,
  didYouMean,
  type Fields,
  type FieldsData,
  getLogger,
  PERSPECTIVES,
  SeededRandom,
  type SpawnData,
  validateData,
  type ValidationProblem,
  type World,
} from "@toyart/core";
import { resolveStyleSpec, styleErrors } from "@toyart/style";
import { spawnInputs } from "../entities/spawn_entries.ts";
import type { ResolvedLevel } from "../seams.ts";
import type { LevelContext, LevelDefinition } from "./level_definition.ts";
import type { LevelDocument } from "./level_document.ts";
import { levelPhysicsOf } from "./level_physics.ts";
import { placeAtSpawnPoint } from "./spawn_points.ts";

const levelLog = getLogger("level");

/**
 * Internal (M02 contract §10.3), outside phases (TAE1110):
 *
 * 1. validate `level.entities` (TAE1001, TAE1003), `level.perspective` (TAE1114) and
 *    `level.style` (TAE4003, TAE4005, TAE4006), before anything changes;
 * 2. despawn every Entity (also ones spawned by Plugin setups) and flush, which records the
 *    synthesized trigger and contact exits;
 * 3. `physics.reset()`: a fresh Rapier World and handle space, so a Level loaded twice behaves
 *    identically;
 * 4. set the Perspective when the Level names one, then the Level's style (M03 §12.3);
 * 5. spawn `level.entities` in order and run `level.setup`;
 * 6. place every `atSpawnPoint` Entity at the requested Spawn Point (M04 §6.5 step 7; code Levels
 *    without the marker are untouched);
 * 7. `physics.settle()`, so queries and Character Controllers see the Level from its first Tick.
 *
 * Step 7 of §10.3 (`level.current = level.name`, `level.pending = null`) is done by
 * `loadLevel` in `level_control.ts`, the function every caller uses.
 *
 * Resources and unread events stay as they are. Physics' reset and settle are no-ops before the
 * physics Plugin finished loading.
 */
export function loadLevelNow(
  world: World,
  level: LevelDefinition,
  spawnPoint = "default",
  runScript = true,
): void {
  if (world.phase !== null) {
    throw coreErrors.calledInsidePhase({ method: "loadLevel()", phase: world.phase });
  }
  validateLevel(world, level);

  // Despawning a parent also despawns its children, so later entries may already be gone (a no-op).
  for (const entity of [...world.entities]) world.despawn(entity);
  world.flush();
  levelPhysicsOf(world)?.reset();
  if (level.perspective !== undefined) world.resource("perspective").set(level.perspective);
  applyLevelStyle(world, level);

  for (const data of level.entities ?? []) world.spawn(data);
  if (runScript) level.setup?.(world, levelContext(world, level.name, spawnPoint));
  placeAtSpawnPoint(world, spawnPoint);
  levelPhysicsOf(world)?.settle();
  levelLog.debug(`Level "${level.name}" loaded`, { entities: world.size });
}

/**
 * Internal (M04 §6.5 "Switch"): load a resolved Level document now, outside phases (TAE1110).
 * Settings are validated first (TAE1114, TAE4003, ...); then every Entity is despawned, physics is
 * reset, the Perspective and style are applied, the resolved entries spawn through the two-pass
 * spawner, the Level Script runs, `atSpawnPoint` Entities are placed and physics settles.
 */
export function loadResolvedLevelNow(
  world: World,
  resolved: ResolvedLevel,
  spawnPoint = defaultSpawnPoint(resolved.document),
  runScript = true,
  spawn: SpawnResolvedOptions = {},
): void {
  if (world.phase !== null) {
    throw coreErrors.calledInsidePhase({ method: "loadLevel()", phase: world.phase });
  }
  const document = resolved.document;
  const settings: LevelDefinition = {
    name: document.name,
    ...(document.settings?.perspective === undefined
      ? {}
      : { perspective: document.settings.perspective }),
    ...(document.settings?.style === undefined ? {} : { style: document.settings.style }),
    ...(document.settings?.styleTransition === undefined
      ? {}
      : { styleTransition: document.settings.styleTransition }),
  };
  validateLevel(world, settings);
  const script = resolved.scriptName === null
    ? undefined
    : world.resource("levelScripts").get(resolved.scriptName);

  for (const entity of [...world.entities]) world.despawn(entity);
  world.flush();
  levelPhysicsOf(world)?.reset();
  if (settings.perspective !== undefined) world.resource("perspective").set(settings.perspective);
  applyLevelStyle(world, settings);
  spawnResolvedEntries(world, resolved, document.name, spawn);
  if (runScript) script?.(world, levelContext(world, document.name, spawnPoint));
  placeAtSpawnPoint(world, spawnPoint);
  levelPhysicsOf(world)?.settle();
  levelLog.debug(`Level "${document.name}" loaded`, { entities: world.size });
}

/** The spawn point a Level document loads at when the caller names none (M08 §13.1). */
export function defaultSpawnPoint(document: Readonly<LevelDocument> | null | undefined): string {
  return document?.settings?.spawnPoint ?? "default";
}

/** What a Level Script (or `setup`) receives for the Level `levelName`. */
export function levelContext(world: World, levelName: string, spawnPoint: string): LevelContext {
  return {
    random: new SeededRandom(deriveSeed(world.seed, "level", levelName)),
    log: levelLog,
    spawnPoint,
  };
}

/** Options of {@link spawnResolvedEntries}. */
export interface SpawnResolvedOptions {
  /** Default true: entries with `persistence.editorOnly` are not spawned (false: the editor). */
  readonly skipEditorOnly?: boolean;
}

/** Spawns resolved Level entries (or a subset) with their Stable IDs and `prefabInstance`. */
export function spawnResolvedEntries(
  world: World,
  resolved: Pick<ResolvedLevel, "entries">,
  levelName: string,
  options: SpawnResolvedOptions = {},
): ReturnType<typeof spawnInputs> {
  return spawnInputs(
    world,
    resolved.entries.map((entry) => ({
      key: entry.uid,
      uid: entry.uid,
      components: entry.data,
      ...(entry.prefabInstance === null ? {} : {
        runtime: {
          prefabInstance: {
            prefab: entry.prefabInstance.prefab,
            path: entry.prefabInstance.path,
            unresolved: entry.prefabInstance.unresolved === true,
          },
        },
      }),
      path: entry.source,
    })),
    {
      purpose: "authored",
      externalRefs: "live",
      skipEditorOnly: options.skipEditorOnly ?? true,
      rejectRuntimeComponents: true,
      site: "loadLevel()",
      level: levelName,
    },
  );
}

/** True when the Level's style fades in (`styleTransition` with durationS > 0; its default is 2). */
function levelStyleTransitions(level: LevelDefinition): boolean {
  const transition = level.styleTransition;
  return transition !== undefined && (transition.durationS ?? 2) > 0;
}

/**
 * The Level's style (M03 §12.3): `style.set` without `styleTransition` (or with durationS 0),
 * otherwise `style.transition` with those options. Validated by {@link validateLevelStyle} first.
 */
function applyLevelStyle(world: World, level: LevelDefinition): void {
  if (level.style === undefined) return;
  const style = world.resource("style");
  if (levelStyleTransitions(level)) style.transition(level.style, level.styleTransition);
  else style.set(level.style);
}

/**
 * Step 1 for `level.style` (M03 §12.3): resolving it throws TAE4003 / TAE4005 / TAE4006; a
 * transition to a preset with another `camera.projection` throws TAE4012 (§4.1), all before
 * anything changes. Level loads may allocate, so reading `style.preset` here is fine.
 */
function validateLevelStyle(world: World, level: LevelDefinition): void {
  if (level.style === undefined) return;
  const style = world.resource("style");
  const resolved = resolveStyleSpec(level.style, style.registry);
  if (!levelStyleTransitions(level)) return;
  const from = style.preset.camera.projection;
  const to = resolved.camera.projection;
  if (from !== to) {
    throw styleErrors.projectionNotBlendable({
      site: `Level "${level.name}" styleTransition`,
      from,
      to,
    });
  }
}

/**
 * Internal: check a Level without changing anything. Every entry is validated whatever the Game's
 * `validate` option says: an unknown Component name throws TAE1001, invalid data throws one TAE1003
 * whose `details.level` names the Level and whose problem paths look like `entities[3].mesh.shape`,
 * and an unknown `perspective` throws TAE1114 with did-you-mean.
 */
export function validateLevel(world: World, level: LevelDefinition): void {
  validateLevelEntities(world, level.name, level.entities ?? []);
  validateLevelStyle(world, level);
  const perspective: unknown = level.perspective;
  if (perspective !== undefined && !(PERSPECTIVES as readonly unknown[]).includes(perspective)) {
    const value = String(perspective);
    throw coreErrors.invalidPerspective({
      value,
      site: `Level "${level.name}" perspective`,
      candidates: didYouMean(value, PERSPECTIVES),
    });
  }
}

/** Throws TAE1001 for the first unknown Component name, or one TAE1003 with every problem. */
function validateLevelEntities(
  world: World,
  levelName: string,
  entities: readonly SpawnData[],
): void {
  const problems: ValidationProblem[] = [];
  for (let i = 0; i < entities.length; i++) {
    const entry: unknown = entities[i];
    const path = `entities[${i}]`;
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      problems.push({
        path,
        message: "expected an object of Component data, e.g. { transform: {} }",
        expected: "object",
        received: entry === null ? "null" : Array.isArray(entry) ? "array" : typeof entry,
      });
      continue;
    }
    for (const [name, value] of Object.entries(entry)) {
      if (value === undefined) continue;
      const registered = world.registry.component(name);
      if (registered === undefined) {
        throw coreErrors.unknownComponent({
          name,
          site: `Level "${levelName}" ${path}`,
          candidates: world.registry.similarNames("component", name),
        });
      }
      const fields: Fields = registered.fields;
      const data = createData(fields, value as DeepPartial<FieldsData<Fields>>);
      problems.push(...validateData(fields, data, `${path}.${name}`));
    }
  }
  if (problems.length > 0) {
    throw coreErrors.invalidComponentData({ site: "loadLevel()", level: levelName }, problems);
  }
}
