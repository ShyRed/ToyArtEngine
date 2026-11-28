/**
 * Levels (moves to @toyart/world in M04 with the same signature): plain spawn data plus an optional
 * setup function and an optional Perspective.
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
  type Logger,
  type Perspective,
  PERSPECTIVES,
  SeededRandom,
  type SpawnData,
  validateData,
  type ValidationProblem,
  type World,
} from "@toyart/core";
import {
  resolveStyleSpec,
  styleErrors,
  type StyleSpec,
  type StyleTransitionOptions,
} from "@toyart/style";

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
  /** Set on the perspective Resource before entities spawn. Omitted: the Perspective stays as it is. */
  readonly perspective?: Perspective;
  /** Applied at Level load after the Perspective, before entities spawn. Omitted: style unchanged. */
  readonly style?: StyleSpec;
  /** Omitted or durationS 0: style.set (instant). Otherwise style.transition with these options. */
  readonly styleTransition?: StyleTransitionOptions;
}

/** Define a Level (an identity helper that keeps the definition's type). */
export function defineLevel(definition: LevelDefinition): LevelDefinition {
  return definition;
}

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
 * 6. `physics.settle()`, so queries and Character Controllers see the Level from its first Tick.
 *
 * Step 7 of §10.3 (`level.current = level.name`, `level.pending = null`) is done by
 * `loadLevel` in `level_control.ts`, the function every caller uses.
 *
 * Resources and unread events stay as they are. Physics' reset and settle are no-ops before the
 * physics Plugin finished loading.
 */
export function loadLevelNow(world: World, level: LevelDefinition): void {
  if (world.phase !== null) {
    throw coreErrors.calledInsidePhase({ method: "loadLevel()", phase: world.phase });
  }
  validateLevel(world, level);

  // Despawning a parent also despawns its children, so later entries may already be gone (a no-op).
  for (const entity of [...world.entities]) world.despawn(entity);
  world.flush();
  world.resource("physics").reset();
  if (level.perspective !== undefined) world.resource("perspective").set(level.perspective);
  applyLevelStyle(world, level);

  for (const data of level.entities ?? []) world.spawn(data);
  level.setup?.(world, {
    random: new SeededRandom(deriveSeed(world.seed, "level", level.name)),
    log: levelLog,
  });
  world.resource("physics").settle();
  levelLog.debug(`Level "${level.name}" loaded`, { entities: world.size });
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
