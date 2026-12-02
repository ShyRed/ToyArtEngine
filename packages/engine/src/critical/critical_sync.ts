/**
 * The change step of `engine.criticalContent` (M12 contract §13.1, §13.4, §13.6): runs only when
 * the Level, its Level Recipe setting, the `criticalData` store's revision or the connectivity
 * changed since the last Frame. It (re)builds the runtime Entities for new Critical Data, applies
 * cosmetic override changes in place, starts holding characters on a Level load that needs
 * Critical Data, and reports TAE9021 when there is none to wait for.
 *
 * Loads with the generation code. Internal module.
 *
 * @module
 */

import type { CriticalDataStore, Logger, World } from "@toyart/core";
import { levelChunkKey } from "@toyart/world";
import { engineErrors } from "../engine_errors.ts";
import { buildCriticalEntities, clearCriticalEntities, typedOverrides } from "./critical_build.ts";
import {
  type CriticalConnectivity,
  type CriticalRuntime,
  markCriticalReady,
} from "./critical_runtime.ts";
import {
  type CheckedLevelRecipe,
  checkLevelRecipe,
  readLevelRecipeSetting,
} from "./critical_setting.ts";

/** What the System read this Frame. */
export interface CriticalFrameInputs {
  /** The Level document, or the code Level's name (identity of a Level load). */
  readonly level: unknown;
  /** The Level's name or Asset ID for messages. */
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
    runtime.warnedUnavailable = false;
    runtime.liftPending = false;
    markCriticalReady(runtime); // reset below when the new Level needs Critical Data
  }
  let checked: CheckedLevelRecipe | null = null;
  if (settingChanged) {
    const hadCriticalSteps = !levelChanged && runtime.hasCriticalSteps;
    runtime.setting = readLevelRecipeSetting(inputs.setting);
    checked = runtime.setting === null ? null : checkLevelRecipe(world, runtime.setting, log);
    runtime.hasCriticalSteps = checked?.hasCriticalSteps ?? false;
    runtime.chunk = inputs.document === null
      ? { x: 0, z: 0 }
      : { ...levelChunkKey(inputs.document) };
    // A Level load (or a Level Recipe newly set) that needs Critical Data waits for it.
    if (runtime.hasCriticalSteps && !hadCriticalSteps && runtime.revision === 0) {
      startWaiting(runtime);
    }
  }
  const setting = runtime.setting;
  if (setting === null || !runtime.hasCriticalSteps) {
    // A Level without a Level Recipe (invariant 8), an unknown Recipe (TAE7918) or cosmetic only.
    if (runtime.entities.length > 0) clearCriticalEntities(world, runtime);
    runtime.revision = 0;
    if (!runtime.ready) markCriticalReady(runtime);
    return;
  }
  const data = inputs.store?.get(runtime.chunk);
  if (data === undefined) {
    reportUnavailable(runtime, inputs, log);
    return;
  }
  const rebuild = data.revision !== runtime.revision || setting.name !== runtime.builtName ||
    setting.seed !== runtime.builtSeed;
  if (rebuild) {
    checked ??= checkLevelRecipe(world, setting, log);
    const hadData = runtime.revision > 0;
    clearCriticalEntities(world, runtime);
    buildCriticalEntities(world, runtime, data, setting, checked?.cosmetic ?? {}, log);
    runtime.revision = data.revision;
    runtime.builtName = setting.name;
    runtime.builtSeed = setting.seed;
    runtime.builtAtTick = inputs.tick;
    runtime.lastApplyMs = Date.now();
    if (hadData) runtime.liftPending = true;
    return;
  }
  if (checked !== null && runtime.recipeEntity?.recipe !== undefined) {
    // Only overrides changed: cosmetic ones apply in place, colliders stay (invariant 6).
    runtime.recipeEntity.recipe.overrides = typedOverrides(checked.cosmetic) as never;
  }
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
