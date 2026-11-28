/**
 * Level resolution (WLD-01, WLD-03, M04 §6.5 step 3): a Level document becomes a
 * {@link ResolvedLevel}: its layer migrated to current Component versions, Prefab instances expanded
 * in place (root, then children in Prefab order), references rewritten to absolute Stable IDs and
 * checked, every Component value validated. Nothing in the World changes, so a broken Level fails
 * before the switch.
 *
 * A missing or failed Prefab does not fail the Level: its instance becomes one placeholder Entity
 * (`prefabInstance.unresolved`), and its `$overrides` and every reference to its children are set
 * aside (written as null) and reported in the Level's TAE7308 warning.
 *
 * @module
 */

import { assetsErrors, DEFAULT_DOCUMENT_LIMITS, type DocumentLimits } from "@toyart/assets";
import { isToyArtError, type RegistryView, type ValidationProblem } from "@toyart/core";
import { isInstanceEntry } from "../entities/entry_rules.ts";
import { migrateEntityEntries } from "../entities/migrate_entity_entries.ts";
import { entryMode } from "../entities/validate_entries.ts";
import { type PrefabSource, resolvePrefab } from "../prefabs/resolve_prefab.ts";
import type { ResolvedLevel } from "../seams.ts";
import { worldErrors } from "../world_errors.ts";
import type { LevelDocument } from "./level_document.ts";
import { LevelExpander, type PrefabResult } from "./level_expander.ts";
import type { LevelScripts } from "./level_scripts.ts";

/** What resolution needs. */
export interface ResolveLevelContext {
  readonly registry: RegistryView;
  readonly prefabs: PrefabSource;
  /** Checks `script` (TAE7303); null skips the check (pure tools). */
  readonly levelScripts: LevelScripts | null;
  readonly limits?: DocumentLimits;
  readonly checkLeaves?: boolean;
  /** The Level's transitive dependencies (reported in the result). */
  readonly dependencies?: readonly string[];
}

/** A resolved Level plus what its TAE7308 warning reports. */
export interface LevelResolution {
  readonly level: ResolvedLevel;
  /** Prefabs that were missing or failed (each became a placeholder Entity). */
  readonly failedPrefabs: readonly string[];
  /** Paths of overrides and references set aside because their Prefab is missing or failed. */
  readonly setAside: readonly string[];
}

/**
 * Resolve `document` (already loaded: envelope, format migrations and structure checked). Throws
 * TAE7201 (migrations), TAE7303, TAE7304, TAE7407, TAE7409, TAE1001, TAE1003, TAE1009, TAE7206.
 */
export function resolveLevel(
  document: Readonly<LevelDocument>,
  ctx: ResolveLevelContext,
): LevelResolution {
  const problems: ValidationProblem[] = [];
  const migrated = migrateEntityEntries(
    document.entities as readonly Readonly<Record<string, unknown>>[],
    document.componentVersions,
    ctx.registry,
    problems,
    { modeOf: (entry) => entryMode(entry, false), checkLeaves: ctx.checkLeaves },
  );
  if (problems.length > 0) {
    throw assetsErrors.invalidDocument({ assetId: document.id, count: problems.length }, problems);
  }
  const resolvedDocument: LevelDocument = {
    ...document,
    componentVersions: migrated.componentVersions,
    entities: migrated.entries,
  };
  checkSettings(resolvedDocument, ctx);

  const limit = (ctx.limits ?? DEFAULT_DOCUMENT_LIMITS).maxExpandedEntities;
  const prefabCache = new Map<string, PrefabResult>();
  const expander = new LevelExpander(ctx, limit, document.name);
  migrated.entries.forEach((entry, index) => {
    const record = entry as Readonly<Record<string, unknown>>;
    if (isInstanceEntry(record)) {
      const prefab = String(record.$prefab);
      let result = prefabCache.get(prefab);
      if (result === undefined) {
        result = tryResolvePrefab(prefab, ctx);
        prefabCache.set(prefab, result);
      }
      expander.addInstance(record, index, result);
    } else {
      expander.addPlain(record, index);
    }
  });
  const entries = expander.finish();
  return {
    level: {
      document: resolvedDocument,
      entries,
      scriptName: typeof document.script === "string" ? document.script : null,
      dependencies: ctx.dependencies ?? [],
    },
    failedPrefabs: expander.failedPrefabs,
    setAside: expander.setAside,
  };
}

/** TAE7304 for a recipe, TAE7303 for an unknown script. */
function checkSettings(document: Readonly<LevelDocument>, ctx: ResolveLevelContext): void {
  const recipe = document.settings?.recipe;
  if (recipe !== undefined && recipe !== null) {
    throw worldErrors.levelRecipeNotSupported({ level: document.name });
  }
  if (typeof document.script === "string" && ctx.levelScripts !== null) {
    ctx.levelScripts.get(document.script); // TAE7303 with did-you-mean
  }
}

/** The resolved Prefab, or the error that makes the instance a placeholder. */
function tryResolvePrefab(id: string, ctx: ResolveLevelContext): PrefabResult {
  try {
    return resolvePrefab(id, {
      registry: ctx.registry,
      source: ctx.prefabs,
      limits: ctx.limits,
      checkLeaves: ctx.checkLeaves,
    });
  } catch (error) {
    if (isToyArtError(error)) return error;
    throw error;
  }
}
