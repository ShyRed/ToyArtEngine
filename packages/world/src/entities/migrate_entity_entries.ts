/**
 * Component migrations of one document layer (WLD-05, M04 §4.1 "Migration order inside one
 * document"): former Component names are renamed, the required and complete `componentVersions`
 * is checked (rule R5), and every Component value is migrated with core `migrateComponentData` in
 * the mode its entry kind asks for ("full" for complete entries, "patch" for instance entries,
 * `$overrides` and variant patch entries). The result holds current versions only.
 *
 * @module
 */

import {
  migrateComponentData,
  type MigrationMode,
  type RegisteredComponent,
  type RegistryView,
  type ValidationProblem,
} from "@toyart/core";
import { isRecord, setOwn } from "./document_data.ts";
import type { EntityDocument } from "./entity_document.ts";

/** Options of {@link migrateEntityEntries}. */
export interface MigrateEntityEntriesOptions {
  /** Prefix of problem paths. Default "entities". */
  readonly path?: string;
  /** Mode of one entry's own Component keys; `$overrides` patches always migrate in "patch" mode. */
  readonly modeOf: (entry: Readonly<Record<string, unknown>>, index: number) => MigrationMode;
  /** Run the leaf diff after every step (default true: tests, tools and dev builds). */
  readonly checkLeaves?: boolean;
}

/** The migrated layer. */
export interface MigratedEntityEntries {
  /** New entry objects (the input is never mutated); Component keys use current names. */
  readonly entries: readonly EntityDocument[];
  /** Every Component key the entries use -> its current version (plus kept unused entries), sorted. */
  readonly componentVersions: Readonly<Record<string, number>>;
}

/** Entry keys that are not Component keys. */
const ENTRY_KEYS = new Set(["id", "$prefab", "$add", "$overrides"]);

/** True when `key` of an entry is a Component key (not `id`, not a `$` key). */
export function isComponentKey(key: string): boolean {
  return !ENTRY_KEYS.has(key) && !key.startsWith("$");
}

/** Former Component name -> current name, for every registered Component. */
export function formerNameMap(registry: RegistryView): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  for (const component of registry.components()) {
    for (const former of component.formerNames) map.set(former, component.name);
  }
  return map;
}

/** `key` renamed through the former-name map (current names stay). */
function currentName(formerNames: ReadonlyMap<string, string>, key: string): string {
  return formerNames.get(key) ?? key;
}

/** A patch map (entry or `$overrides` value) with Component keys renamed. */
function renameKeys(
  value: Readonly<Record<string, unknown>>,
  formerNames: ReadonlyMap<string, string>,
  path: string,
  problems: ValidationProblem[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    const name = isComponentKey(key) ? currentName(formerNames, key) : key;
    if (name !== key && Object.hasOwn(value, name)) {
      problems.push({
        path: `${path}.${key}`,
        message:
          `TAE7201: "${key}" is a former name of "${name}", which the entry also has; keep one`,
      });
      continue;
    }
    setOwn(out, name, value[key]);
  }
  return out;
}

/**
 * Rename former names, check `componentVersions` (R5: TAE7201 "componentVersions lacks ...") and
 * migrate every Component value of `entries` to its current version. Problems are pushed (codes at
 * the start of their messages: TAE7201, TAE7204, TAE7207); the input is never mutated.
 */
export function migrateEntityEntries(
  entries: readonly Readonly<Record<string, unknown>>[],
  componentVersions: Readonly<Record<string, unknown>>,
  registry: RegistryView,
  problems: ValidationProblem[],
  options: MigrateEntityEntriesOptions,
): MigratedEntityEntries {
  const formerNames = formerNameMap(registry);
  const base = options.path ?? "entities";
  const versions = renameKeys(componentVersions, formerNames, "componentVersions", problems);
  const used = new Set<string>();
  const migrateOne = (
    name: string,
    value: unknown,
    mode: MigrationMode,
    path: string,
  ): unknown => {
    used.add(name);
    const component = registry.component(name);
    if (component === undefined || !isRecord(value)) return value; // reported by validation
    const stored = Object.hasOwn(versions, name) ? versions[name] : undefined;
    if (typeof stored !== "number") return value; // R5 problem below
    return migrateComponentData(component, value, stored, mode, problems, path, {
      checkLeaves: options.checkLeaves ?? true,
    });
  };

  const migrated = entries.map((raw, index) => {
    const path = `${base}[${index}]`;
    if (!isRecord(raw)) return raw as EntityDocument;
    const entry = renameKeys(raw, formerNames, path, problems);
    const mode = options.modeOf(raw, index);
    for (const key of Object.keys(entry)) {
      if (isComponentKey(key)) {
        entry[key] = migrateOne(key, entry[key], mode, `${path}.${key}`);
      }
    }
    const overrides = entry.$overrides;
    if (isRecord(overrides)) {
      const next: Record<string, unknown> = {};
      for (const childPath of Object.keys(overrides)) {
        const patch = overrides[childPath];
        const at = `${path}.$overrides.${childPath}`;
        if (!isRecord(patch)) {
          setOwn(next, childPath, patch);
          continue;
        }
        const renamed = renameKeys(patch, formerNames, at, problems);
        for (const key of Object.keys(renamed)) {
          renamed[key] = migrateOne(key, renamed[key], "patch", `${at}.${key}`);
        }
        setOwn(next, childPath, renamed);
      }
      entry.$overrides = next;
    }
    return entry as EntityDocument;
  });

  return {
    entries: migrated,
    componentVersions: currentVersions(versions, used, registry, problems),
  };
}

/** R5 check and the rewritten map: used Components at their current versions, sorted. */
function currentVersions(
  versions: Readonly<Record<string, unknown>>,
  used: ReadonlySet<string>,
  registry: RegistryView,
  problems: ValidationProblem[],
): Readonly<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const name of [...used].sort()) {
    const component: RegisteredComponent | undefined = registry.component(name);
    if (component === undefined) continue; // unknown names are reported by validation
    if (!Object.hasOwn(versions, name)) {
      problems.push({
        path: "componentVersions",
        message:
          `TAE7201: componentVersions lacks "${name}" (current version ${component.version}); every Component a document uses needs an entry`,
        expected: `"${name}": <version>`,
        received: "no entry",
      });
    }
    setOwn(out, name, component.version);
  }
  for (const name of Object.keys(versions).sort()) {
    if (Object.hasOwn(out, name)) continue;
    const component = registry.component(name);
    const value = versions[name];
    setOwn(out, name, component?.version ?? (typeof value === "number" ? value : 1));
  }
  const sorted: Record<string, number> = {};
  for (const name of Object.keys(out).sort()) setOwn(sorted, name, out[name]);
  return sorted;
}
