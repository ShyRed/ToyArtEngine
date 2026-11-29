/**
 * Validation of an entity entry list as the document formats run it (M04 §3.2 note, D2): the
 * structural rules, then (when the Game's registry is known) the per-layer Component migrations and
 * a schema check of every migrated Component value. Internal module.
 *
 * @module
 */

import {
  decodeComponentData,
  type DocumentPurpose,
  type FieldDef,
  type Fields,
  type RegisteredComponent,
  type ValidationProblem,
} from "@toyart/core";
import { isRecord, setOwn } from "./document_data.ts";
import {
  checkEntryStructure,
  type EntryRulesOptions,
  isAddEntry,
  isInstanceEntry,
} from "./entry_rules.ts";
import {
  isComponentKey,
  type MigratedEntityEntries,
  migrateEntityEntries,
} from "./migrate_entity_entries.ts";

/** Options of {@link validateEntityEntries}. */
export interface ValidateEntriesOptions extends EntryRulesOptions {
  /** Run the migration leaf diff (default true). */
  readonly checkLeaves?: boolean;
}

/**
 * Structure, migration and data problems of `entries`; returns the migrated layer when a registry
 * is known (null otherwise or when the list is not an array).
 */
export function validateEntityEntries(
  entries: unknown,
  componentVersions: unknown,
  problems: ValidationProblem[],
  options: ValidateEntriesOptions,
): MigratedEntityEntries | null {
  checkEntryStructure(entries, problems, options);
  const registry = options.registry;
  if (registry === null || !Array.isArray(entries) || !isRecord(componentVersions)) return null;
  const kind = options.kind;
  const migrated = migrateEntityEntries(entries, componentVersions, registry, problems, {
    path: options.path,
    checkLeaves: options.checkLeaves,
    modeOf: (entry) => entryMode(entry, kind === "variant"),
  });
  const purpose: DocumentPurpose = kind === "dump" ? "dump" : "authored";
  const base = options.path ?? "entities";
  migrated.entries.forEach((entry, index) => {
    if (!isRecord(entry)) return;
    const path = `${base}[${index}]`;
    const patch = entryMode(entry, kind === "variant") === "patch";
    checkComponentMap(entry, patch, purpose, path, registry.component.bind(registry), problems);
    const overrides = entry.$overrides;
    if (isRecord(overrides)) {
      for (const childPath of Object.keys(overrides)) {
        const value = overrides[childPath];
        if (isRecord(value)) {
          const at = `${path}.$overrides.${childPath}`;
          checkComponentMap(value, true, purpose, at, registry.component.bind(registry), problems);
        }
      }
    }
  });
  return migrated;
}

/** Migration mode of an entry's own Component keys. */
export function entryMode(
  entry: Readonly<Record<string, unknown>>,
  variant: boolean,
): "full" | "patch" {
  if (isInstanceEntry(entry)) return "patch";
  return variant && !isAddEntry(entry) ? "patch" : "full";
}

/** Schema-checks every Component value of one patch map. */
function checkComponentMap(
  map: Readonly<Record<string, unknown>>,
  patch: boolean,
  purpose: DocumentPurpose,
  path: string,
  lookup: (name: string) => RegisteredComponent | undefined,
  problems: ValidationProblem[],
): void {
  for (const key of Object.keys(map)) {
    if (!isComponentKey(key)) continue;
    const value = map[key];
    const component = lookup(key);
    if (component === undefined || !isRecord(value)) continue; // reported structurally
    checkComponentValue(component, value, patch, purpose, `${path}.${key}`, problems);
  }
}

/**
 * Schema problems of one Component value in document form. A patch may clear optional fields with
 * `null` (§4.2), so those are removed before the check.
 */
export function checkComponentValue(
  component: RegisteredComponent,
  value: Readonly<Record<string, unknown>>,
  patch: boolean,
  purpose: DocumentPurpose,
  path: string,
  problems: ValidationProblem[],
): void {
  const checked = patch ? withoutClearedOptionals(component.fields, value) : value;
  decodeComponentData(component, checked, { purpose, onRef: () => {} }, problems, path);
}

/**
 * A copy without `null` values on optional fields and on record keys whose values are optional
 * (nested objects and records included), the nulls a patch merge clears (core `mergeData`).
 */
export function withoutClearedOptionals(
  fields: Fields,
  value: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    const def: FieldDef | undefined = Object.hasOwn(fields, key) ? fields[key] : undefined;
    const item = value[key];
    if (def?.kind === "optional" && item === null) continue;
    setOwn(out, key, def === undefined ? item : withoutClearedValue(def, item));
  }
  return out;
}

/** One patch value without the nulls a merge clears inside it. */
function withoutClearedValue(def: FieldDef, item: unknown): unknown {
  const inner = def.kind === "optional" ? def.field : def;
  if (!isRecord(item)) return item;
  if (inner.kind === "object") return withoutClearedOptionals(inner.fields, item);
  if (inner.kind !== "record") return item;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(item)) {
    if (inner.value.kind === "optional" && item[key] === null) continue;
    setOwn(out, key, withoutClearedValue(inner.value, item[key]));
  }
  return out;
}
