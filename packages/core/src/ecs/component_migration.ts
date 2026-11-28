/**
 * Component migrations (M04 §4.1, WLD-05): ordered upgrade steps of a Component's stored data, and
 * the define-time check that they cover every older version (TAE1011).
 *
 * @module
 */

import { coreErrors } from "../errors/core_errors.ts";
import type { ValidationProblem } from "../errors/toyart_error.ts";
import type { RegisteredComponent } from "../schedule/registry.ts";
import type { ComponentDefinition } from "./component.ts";
import { cloneUnknown, isPlainObject, setOwnValue } from "./field_value_helpers.ts";
import { checkNoDroppedLeaves, type MigrationPaths } from "./leaf_paths.ts";

/**
 * "full": the data is a complete entry (Level entries that are not instances, Prefab entries that are
 * not instances or variant patches, `$add` entries, Saves, dumps): a missing field means its default.
 * "patch": the data patches a lower layer (instance entries, `$overrides`, variant patch entries): a
 * missing field means "inherit", so nothing may be filled in.
 */
export type MigrationMode = "full" | "patch";

/**
 * One upgrade step of a Component's stored data (document form: references are strings).
 * `moves`/`removes` (MigrationPaths, §3.4) use field paths relative to the Component data:
 * { moves: { speed: "maxSpeed" } }, { removes: ["legacy", "points[].w"] }.
 */
export interface ComponentMigration extends MigrationPaths {
  /** The version this step upgrades from (to `from + 1`). */
  readonly from: number;
  /** One sentence for logs and the catalog: what changed. */
  readonly doc: string;
  /**
   * Old defaults of this step's input version, by field path ("speed", "ground.maxSpeed"). In "full"
   * mode the engine writes each one where the input lacks it, before calling `migrate`; in "patch"
   * mode it never does. This is how a step that changes a default keeps compact files meaning what
   * they meant (rule R4) without turning inheriting patches into overrides.
   */
  readonly defaults?: Readonly<Record<string, unknown>>;
  /**
   * Pure. Receives the stored object (compact; in "full" mode with `defaults` filled in). Must treat a
   * missing field as "absent" (leave it absent) so the same function serves both modes.
   */
  migrate(
    data: Record<string, unknown>,
    context: { readonly mode: MigrationMode },
  ): Record<string, unknown>;
}

/**
 * Throw TAE1011 unless `migrations` has exactly one step per older version: `from` values
 * 1..version-1, contiguous, no duplicates; `version` is an integer >= 1.
 */
export function checkComponentMigrations(
  component: string,
  version: number,
  migrations: readonly ComponentMigration[],
): void {
  const found = migrations.map((migration) => migration.from);
  const missing: number[] = [];
  if (!Number.isSafeInteger(version) || version < 1) {
    throw coreErrors.invalidComponentMigrations({ component, version, missing: [1], found });
  }
  for (let from = 1; from < version; from++) {
    if (found.filter((value) => value === from).length !== 1) missing.push(from);
  }
  const stray = found.some((from) => !Number.isSafeInteger(from) || from < 1 || from >= version);
  if (missing.length > 0 || stray) {
    throw coreErrors.invalidComponentMigrations({ component, version, missing, found });
  }
}

/**
 * Apply `def.migrations` from `fromVersion` to `def.version` (TAE7207 when fromVersion > def.version).
 * With `checkLeaves` (default true in tests, tools and dev builds) runs checkNoDroppedLeaves after each
 * step; leaves added by `defaults` filling count as part of the step's input.
 */
export function migrateComponentData(
  def: ComponentDefinition | RegisteredComponent,
  data: Record<string, unknown>,
  fromVersion: number,
  mode: MigrationMode,
  problems: ValidationProblem[],
  path?: string,
  options?: { readonly checkLeaves?: boolean },
): Record<string, unknown> {
  const at = path ?? "";
  if (!Number.isSafeInteger(fromVersion) || fromVersion < 1) {
    problems.push({
      path: at,
      message: `the stored version of "${def.name}" must be an integer >= 1, got ${
        String(fromVersion)
      }`,
      expected: "an integer >= 1",
      received: String(fromVersion),
    });
    return data;
  }
  if (fromVersion > def.version) {
    // Core cannot raise the assets code itself; the message carries it for the caller (TAE7207).
    problems.push({
      path: at,
      message:
        `TAE7207: the document stores "${def.name}" version ${fromVersion}; the registered Component is version ${def.version}`,
      expected: `a version <= ${def.version}`,
      received: String(fromVersion),
    });
    return data;
  }
  const checkLeaves = options?.checkLeaves ?? true;
  let current = data;
  for (let version = fromVersion; version < def.version; version++) {
    const step = def.migrations.find((migration) => migration.from === version);
    if (step === undefined) continue; // defineComponent guarantees every step (TAE1011)
    const input = mode === "full" ? withDefaults(current, step.defaults) : cloneData(current);
    const output = step.migrate(input, { mode });
    if (typeof output !== "object" || output === null || Array.isArray(output)) {
      problems.push({
        path: at,
        message: `migration "${def.name}" ${version} -> ${version + 1} returned no object`,
        expected: "an object",
        received: output === null ? "null" : typeof output,
      });
      return current;
    }
    if (checkLeaves) {
      const found: ValidationProblem[] = [];
      checkNoDroppedLeaves(
        input,
        output,
        step,
        `component ${def.name} ${version} -> ${version + 1}`,
        found,
      );
      for (const problem of found) {
        problems.push({
          ...problem,
          path: at === "" ? problem.path : `${at}.${problem.path}`,
          message: `TAE7204: ${problem.message}`,
        });
      }
    }
    current = output;
  }
  return current;
}

/** A deep copy of JSON-shaped Component data (document form). */
function cloneData(data: Record<string, unknown>): Record<string, unknown> {
  return cloneUnknown(data) as Record<string, unknown>;
}

/**
 * A copy of `data` with each old default written where the data lacks it ("full" mode, rule R4).
 * Paths are dotted field paths; missing intermediate objects are created.
 */
function withDefaults(
  data: Record<string, unknown>,
  defaults: Readonly<Record<string, unknown>> | undefined,
): Record<string, unknown> {
  const copy = cloneData(data);
  if (defaults === undefined) return copy;
  for (const path of Object.keys(defaults)) {
    const keys = path.split(".");
    let target: Record<string, unknown> = copy;
    let blocked = false;
    for (let i = 0; i < keys.length - 1; i++) {
      const key = keys[i];
      const next = Object.hasOwn(target, key) ? target[key] : undefined;
      if (next === undefined) {
        const created: Record<string, unknown> = {};
        setOwnValue(target, key, created);
        target = created;
      } else if (isPlainObject(next)) {
        target = next;
      } else {
        blocked = true; // the stored value is not an object: leave it for validation
        break;
      }
    }
    const last = keys[keys.length - 1];
    if (!blocked && !Object.hasOwn(target, last)) {
      setOwnValue(target, last, cloneUnknown(defaults[path]));
    }
  }
  return copy;
}
