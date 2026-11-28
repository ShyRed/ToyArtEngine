/**
 * Spawning entity documents (WLD-04, CORE-12, M04 §5.4): validate every entry, spawn in entry order
 * with references patched in a second pass, then apply the hierarchy once.
 *
 * @module
 */

import { assetsErrors } from "@toyart/assets";
import {
  type DocumentPurpose,
  type EntityId,
  isLocalRef,
  type ValidationProblem,
  type World,
} from "@toyart/core";
import { cloneJson, replaceAtPath } from "./document_paths.ts";
import { isRecord } from "./document_data.ts";
import type { EntityDocument } from "./entity_document.ts";
import { isComponentKey, migrateEntityEntries } from "./migrate_entity_entries.ts";
import { spawnInputs } from "./spawn_entries.ts";

/** Options of {@link spawnEntityDocuments}. */
export interface SpawnEntityDocumentsOptions {
  /** "authored" for Levels/Prefabs, "save"/"dump" for round trips. */
  readonly purpose: DocumentPurpose;
  /**
   * Component name -> version the entries were written with; complete (rule R5, TAE7201 for a used
   * Component without an entry). Older data is migrated first, in "full" mode (entries passed here
   * are complete; Prefab layers are migrated and merged by resolveLevel/resolvePrefab before this).
   */
  readonly componentVersions: Readonly<Record<string, number>>;
  /** Skip entries with persistence.editorOnly (default true; the M08 editor passes false). */
  readonly skipEditorOnly?: boolean;
  /** Where Stable IDs absent from the document resolve (§5.2). Default "live" for save/dump, "error" for authored. */
  readonly externalRefs?: "live" | "error";
  /** Paths whose 0 is restored to -0 (a Save's or dump's `negativeZero`). */
  readonly negativeZero?: readonly string[];
}

/**
 * Validate every entry (TAE1001 unknown Component with did-you-mean, TAE1003 data with paths,
 * TAE7206 references, TAE1009 duplicate Stable IDs), then spawn in entry order with references
 * patched in a second pass, then applyHierarchy(world). Stable IDs become `uid`; "~<n>" ids do not.
 * Inside a phase the spawns are deferred like world.spawn (pending until the phase-end flush) and
 * applyHierarchy is left to core.hierarchy. Returns the EntityIds in entry order (undefined for skipped entries).
 *
 * Entries are complete (no Prefab instances: `$prefab`, `$add` and `$overrides` are TAE7201; Levels
 * expand them through the Level loader). Older Component versions are migrated in "full" mode first.
 */
export function spawnEntityDocuments(
  world: World,
  entries: readonly EntityDocument[],
  options: SpawnEntityDocumentsOptions,
): readonly (EntityId | undefined)[] {
  const prepared = restoreNegativeZero(entries, options.negativeZero);
  const problems: ValidationProblem[] = [];
  prepared.forEach((entry, index) => {
    if (!isRecord(entry)) {
      problems.push({ path: `entities[${index}]`, message: "an entity entry must be an object" });
      return;
    }
    for (const key of Object.keys(entry)) {
      if (key.startsWith("$")) {
        problems.push({
          path: `entities[${index}].${key}`,
          message: `"${key}" is not valid here: spawnEntityDocuments spawns complete entries`,
        });
      }
    }
    if (typeof entry.id !== "string") {
      problems.push({ path: `entities[${index}].id`, message: 'every entry needs a string "id"' });
    }
  });
  const migrated = migrateEntityEntries(
    prepared,
    options.componentVersions,
    world.registry,
    problems,
    { modeOf: () => "full" },
  );
  if (problems.length > 0) {
    throw assetsErrors.invalidDocument({ count: problems.length }, problems);
  }
  const purpose = options.purpose;
  const inputs = migrated.entries.map((entry, index) => {
    const components: Record<string, unknown> = {};
    for (const key of Object.keys(entry)) {
      if (isComponentKey(key)) components[key] = (entry as Record<string, unknown>)[key];
    }
    const id = entry.id;
    // A Stable ID becomes the uid; "~<n>" is a local key only; anything else is TAE1010.
    const local = isLocalRef(id) && purpose !== "authored";
    return {
      key: id,
      ...(local ? {} : { uid: id }),
      components,
      path: `entities[${index}]`,
    };
  });
  return spawnInputs(world, inputs, {
    purpose,
    externalRefs: options.externalRefs ?? (purpose === "authored" ? "error" : "live"),
    skipEditorOnly: options.skipEditorOnly ?? true,
    rejectRuntimeComponents: purpose === "authored",
    site: "spawnEntityDocuments()",
  });
}

/** A copy of `entries` with -0 written back at every listed path ("entities[3].lean.angleDeg"). */
export function restoreNegativeZero(
  entries: readonly EntityDocument[],
  paths: readonly string[] | undefined,
): Readonly<Record<string, unknown>>[] {
  if (paths === undefined || paths.length === 0) {
    return entries as unknown as Readonly<Record<string, unknown>>[];
  }
  const root = { entities: cloneJson(entries) };
  for (const path of paths) {
    replaceAtPath(root, path, (current) => (current === 0 ? -0 : current));
  }
  return root.entities as unknown as Readonly<Record<string, unknown>>[];
}
