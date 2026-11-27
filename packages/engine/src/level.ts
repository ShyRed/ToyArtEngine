/**
 * Levels (moves to @toyart/world in M04 with the same signature): plain spawn data plus an optional
 * setup function.
 *
 * @module
 */

import {
  coreErrors,
  createData,
  type DeepPartial,
  deriveSeed,
  type Fields,
  type FieldsData,
  getLogger,
  type Logger,
  SeededRandom,
  type SpawnData,
  validateData,
  type ValidationProblem,
  type World,
} from "@toyart/core";

/** What a Level's setup receives besides the World. */
export interface LevelContext {
  /** new SeededRandom(deriveSeed(world.seed, "level", level.name)). */
  readonly random: SeededRandom;
  /** Category "level". */
  readonly log: Logger;
}
/** A Level: the future Level JSON shape plus an optional setup function. */
export interface LevelDefinition {
  /** camelCase. */
  readonly name: string;
  readonly doc?: string;
  /** Spawned in order before setup. The future Level JSON `entities` array, unchanged. */
  readonly entities?: readonly SpawnData[];
  /** Runs after `entities`, outside phases (changes apply at once): references, tweens, seeded placement. */
  readonly setup?: (world: World, ctx: LevelContext) => void;
}

/** Define a Level (an identity helper that keeps the definition's type). */
export function defineLevel(definition: LevelDefinition): LevelDefinition {
  return definition;
}

const levelLog = getLogger("level");

/**
 * Internal: despawn every Entity (also ones spawned by Plugin setups), flush, spawn `level.entities`
 * in order and run `level.setup`. Resources and unread events stay as they are.
 *
 * Every entry is validated before anything is despawned or spawned, whatever the Game's `validate`
 * option says: an unknown Component name throws TAE1001, and invalid data throws one TAE1003 whose
 * `details.level` names the Level and whose problem paths look like `entities[3].mesh.shape`.
 * Inside a phase it throws TAE1110.
 */
export function loadLevel(world: World, level: LevelDefinition): void {
  if (world.phase !== null) {
    throw coreErrors.calledInsidePhase({ method: "loadLevel()", phase: world.phase });
  }
  const entities = level.entities ?? [];
  validateLevelEntities(world, level.name, entities);

  // Despawning a parent also despawns its children, so later entries may already be gone (a no-op).
  for (const entity of [...world.entities]) world.despawn(entity);
  world.flush();

  for (const data of entities) world.spawn(data);
  level.setup?.(world, {
    random: new SeededRandom(deriveSeed(world.seed, "level", level.name)),
    log: levelLog,
  });
  levelLog.debug(`Level "${level.name}" loaded`, { entities: world.size });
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
