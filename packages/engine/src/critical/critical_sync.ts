/**
 * The change step of `engine.criticalContent` (M12 contract §13.1, §13.4, §13.6): runs only when
 * the Level load, its Level Recipe setting, the `criticalData` store's revision or the
 * connectivity changed since the last Frame. It (re)builds the runtime Entities for new Critical
 * Data, applies cosmetic override changes in place, starts holding characters on a Level load that
 * needs Critical Data, and reports TAE9021 when there is none to wait for.
 *
 * The Critical Data decides what is dressed: its colliders are built whenever the Room sent data
 * for this Level (also for a Level whose own document has no Level Recipe, which a Room member
 * sees while another member previews one), and the Level Recipe Entity follows the data's Recipe
 * name, so a member whose document names another Recipe never runs a Recipe whose critical steps
 * the data lacks. The local setting (the document's, or the editor's working one) adds its seed
 * and cosmetic overrides when it names the data's Recipe.
 *
 * Loads with the generation code. Internal module.
 *
 * @module
 */

import type { CriticalChunk, CriticalDataStore, Logger, World } from "@toyart/core";
import { recipesOf } from "@toyart/procgen";
import { procgenErrors } from "@toyart/procgen/generators";
import { levelChunkKey } from "@toyart/world";
import { levelKeyOf } from "../net/realtime_options.ts";
import { engineErrors } from "../engine_errors.ts";
import { buildCriticalEntities, clearCriticalEntities, typedOverrides } from "./critical_build.ts";
import {
  type CriticalConnectivity,
  type CriticalRuntime,
  type LevelRecipeSettingData,
  markCriticalReady,
} from "./critical_runtime.ts";
import { checkLevelRecipe, readLevelRecipeSetting } from "./critical_setting.ts";

/** What the System read this Frame. */
export interface CriticalFrameInputs {
  /** The identity of the Level load (a hot reload keeps it). */
  readonly level: unknown;
  /** The Level's Asset ID or name for messages. */
  readonly levelName: string;
  /** The Level's Chunk Key source (a Level document), or null for code Levels (Chunk 0, 0). */
  readonly document: { readonly chunk?: { readonly x: number; readonly z: number } } | null;
  /** The raw setting (working or document's). */
  readonly setting: unknown;
  readonly store: CriticalDataStore | undefined;
  readonly connectivity: CriticalConnectivity;
  /** Ticks completed (the Entities' bodies exist after the next Tick). */
  readonly tick: number;
}

const NO_OVERRIDES: Readonly<Record<string, number | string | boolean>> = /* @__PURE__ */ Object
  .freeze({});

/** Applies one Frame's changes to `runtime`. */
export function syncCriticalContent(
  world: World,
  runtime: CriticalRuntime,
  inputs: CriticalFrameInputs,
  log: Logger,
): void {
  const levelChanged = inputs.level !== runtime.builtLevel;
  const settingChanged = levelChanged || inputs.setting !== runtime.builtSetting;
  runtime.builtLevel = inputs.level;
  runtime.builtSetting = inputs.setting;
  runtime.builtStoreRevision = inputs.store?.revision ?? -1;
  runtime.builtConnectivity = inputs.connectivity;

  if (levelChanged) {
    clearCriticalEntities(world, runtime);
    runtime.revision = 0;
    runtime.builtData = null;
    runtime.warnedUnavailable = false;
    runtime.liftPending = false;
    markCriticalReady(runtime); // reset below when the new Level needs Critical Data
  }
  if (settingChanged) applySetting(world, runtime, inputs, levelChanged, log);

  const data = inputs.store?.get(runtime.chunk);
  if (data === undefined) {
    if (runtime.builtData !== null && inputs.connectivity !== "connecting") {
      // The Room was left (or another one joined): its Entities go, like its data did.
      clearCriticalEntities(world, runtime);
      runtime.revision = 0;
      runtime.builtData = null;
      runtime.liftPending = false;
    }
    if (runtime.hasCriticalSteps) reportUnavailable(runtime, inputs, log);
    else if (!runtime.ready) markCriticalReady(runtime);
    return;
  }
  if (!runtime.hasCriticalSteps && data.level !== levelKeyOf(inputs.levelName)) {
    // A Level without a Level Recipe (invariant 8), an unknown Recipe (TAE7918) or cosmetic only,
    // and no Critical Data of this Level in the Room.
    if (runtime.entities.length > 0) clearCriticalEntities(world, runtime);
    runtime.revision = 0;
    runtime.builtData = null;
    if (!runtime.ready) markCriticalReady(runtime);
    return;
  }
  const local = runtime.setting !== null && runtime.setting.name === data.recipe
    ? runtime.setting
    : null;
  const seed = (local ?? runtime.setting)?.seed ?? 0;
  if (
    data !== runtime.builtData || data.recipe !== runtime.builtName || seed !== runtime.builtSeed
  ) {
    const hadData = runtime.builtData !== null;
    clearCriticalEntities(world, runtime);
    buildCriticalEntities(world, runtime, data, {
      recipe: recipeOf(world, runtime, data, log),
      seed,
      cosmetic: local === null ? NO_OVERRIDES : runtime.checked?.cosmetic ?? NO_OVERRIDES,
    }, log);
    runtime.revision = data.revision;
    runtime.builtData = data;
    runtime.builtName = data.recipe;
    runtime.builtSeed = seed;
    runtime.builtAtTick = inputs.tick;
    runtime.lastApplyMs = Date.now();
    if (hadData) runtime.liftPending = true;
    return;
  }
  if (settingChanged && local !== null && runtime.recipeEntity?.recipe !== undefined) {
    // Only overrides changed: cosmetic ones apply in place, colliders stay (invariant 6).
    runtime.recipeEntity.recipe.overrides = typedOverrides(
      runtime.checked?.cosmetic ?? NO_OVERRIDES,
    ) as never;
  }
}

/**
 * Reads and checks a changed setting. The checks (TAE7918, TAE7919) run again only when the
 * setting's content changed or a Level loaded: a hot reload's equal setting and a Critical Data
 * revision log nothing again.
 */
function applySetting(
  world: World,
  runtime: CriticalRuntime,
  inputs: CriticalFrameInputs,
  levelChanged: boolean,
  log: Logger,
): void {
  const hadCriticalSteps = !levelChanged && runtime.hasCriticalSteps;
  const previous = runtime.setting;
  runtime.setting = readLevelRecipeSetting(inputs.setting);
  if (levelChanged || !sameSetting(previous, runtime.setting)) {
    runtime.checked = runtime.setting === null
      ? null
      : checkLevelRecipe(world, runtime.setting, log);
  }
  runtime.hasCriticalSteps = runtime.checked?.hasCriticalSteps ?? false;
  runtime.chunk = inputs.document === null ? { x: 0, z: 0 } : { ...levelChunkKey(inputs.document) };
  // A Level load (or a Level Recipe newly set) that needs Critical Data waits for it.
  if (runtime.hasCriticalSteps && !hadCriticalSteps && runtime.revision === 0) {
    startWaiting(runtime);
  }
}

/** True when both settings name the same Recipe, seed and overrides. */
function sameSetting(a: LevelRecipeSettingData | null, b: LevelRecipeSettingData | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.name !== b.name || a.seed !== b.seed) return false;
  const keys = Object.keys(a.overrides);
  if (keys.length !== Object.keys(b.overrides).length) return false;
  return keys.every((key) => Object.is(a.overrides[key], b.overrides[key]));
}

/**
 * The Recipe of the Level Recipe Entity: the data's (the Room's Level Recipe), when registered;
 * otherwise TAE7918 once (unless the local setting named it and its check reported it) and no
 * Level Recipe Entity (colliders are still built).
 */
function recipeOf(
  world: World,
  runtime: CriticalRuntime,
  data: CriticalChunk,
  log: Logger,
): string | null {
  if (data.recipe === "") return null;
  if (recipesOf(world).has(data.recipe)) return data.recipe;
  if (runtime.setting?.name !== data.recipe && !runtime.unknownRecipes.has(data.recipe)) {
    runtime.unknownRecipes.add(data.recipe);
    log.warn(procgenErrors.unknownLevelRecipe({ recipe: data.recipe, candidates: [] }));
  }
  return null;
}

/** Holding starts with the Level load; whenReady() waits. */
function startWaiting(runtime: CriticalRuntime): void {
  runtime.ready = false;
  runtime.warnedUnavailable = false;
  runtime.holding = true;
  runtime.holdStart = -1;
  runtime.held.clear();
}

/** No Critical Data for the Chunk: offline or a server failure ends the wait with TAE9021. */
function reportUnavailable(
  runtime: CriticalRuntime,
  inputs: CriticalFrameInputs,
  log: Logger,
): void {
  const failure = inputs.store?.failure(runtime.chunk);
  let reason: string | null = null;
  if (failure !== undefined) reason = `${failure.code}: ${failure.message}`;
  else if (inputs.connectivity === "offline" && runtime.revision === 0) reason = "no Room";
  if (reason === null) return;
  if (!runtime.warnedUnavailable) {
    runtime.warnedUnavailable = true;
    log.warn(engineErrors.criticalDataUnavailable({ level: inputs.levelName, reason }));
  }
  if (!runtime.ready) markCriticalReady(runtime);
}
