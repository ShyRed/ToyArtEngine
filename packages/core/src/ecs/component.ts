/**
 * Component definitions (CORE-01, CORE-02) with the M04 serialization options (§4.1): schema
 * version, migrations, former names, and the `authored` / `persist` flags.
 *
 * @module
 */

import { checkComponentMigrations, type ComponentMigration } from "./component_migration.ts";
import { checkFields } from "./field_definitions.ts";
import { assertValidName } from "./names.ts";
import type { Fields, FieldsData } from "./schema.ts";

/** A Component definition: a pure value. It is registered per Game through a Plugin. */
export interface ComponentDefinition<N extends string = string, F extends Fields = Fields> {
  readonly kind: "component";
  /** camelCase, unique per Game, never "id". The key on Entity objects and in Level JSON. */
  readonly name: N;
  /** One sentence: what the Component means. Shown in the editor, the catalog and errors. */
  readonly doc: string;
  readonly fields: F;
  /** True for visual-only Components (ComponentOptions.visual). */
  readonly visual: boolean;
  /** Schema version, integer >= 1 (ComponentOptions.version, default 1). */
  readonly version: number;
  /** Upgrade steps from every older version (ComponentOptions.migrations). */
  readonly migrations: readonly ComponentMigration[];
  /** False for runtime-derived Components that never appear in Level/Prefab documents. */
  readonly authored: boolean;
  /** False for Components that are never stored in Saves (recomputed on load). */
  readonly persist: boolean;
  /** Names this Component had before a rename (ComponentOptions.formerNames). */
  readonly formerNames: readonly string[];
}

/** Options of {@link defineComponent}. */
export interface ComponentOptions<F extends Fields> {
  /** One sentence: what the Component means. */
  readonly doc: string;
  readonly fields: F;
  /**
   * Visual-only: the Component holds presentation state (feel, cutouts, particles, zones, readability).
   * It is excluded from the default hashWorld set and gameplay Tick Systems never read it. Default false.
   */
  readonly visual?: boolean;
  /** Schema version, integer >= 1. Default 1. Bump it with a migration whenever stored data would change meaning (rule R4). */
  readonly version?: number;
  /**
   * Names this Component had before a rename (camelCase, not registered by anything else; TAE1004).
   * Documents and `componentVersions` keys using an old name are rewritten to the current name
   * before any version migration (the version carries over); the catalog lists them.
   */
  readonly formerNames?: readonly string[];
  /** Upgrade steps from every older version; `from` values 1..version-1, contiguous (TAE1011). */
  readonly migrations?: readonly ComponentMigration[];
  /**
   * Default true. false = runtime-derived state (characterState, feelPose, prefabInstance): never written
   * to Level/Prefab documents and rejected in them (TAE7201); Saves and World dumps keep it unless persist is false.
   */
  readonly authored?: boolean;
  /** Default true. false = never stored in Saves (recomputed on load); World dumps still include it. */
  readonly persist?: boolean;
}

/**
 * Define a Component. `fields: {}` defines a tag Component (data type `{}`).
 * Throws TAE1004 for an invalid name (or former name), TAE1005 for an invalid field definition and
 * TAE1011 when `migrations` does not cover versions 1..version-1.
 *
 * @example
 * ```ts
 * export const Mover = defineComponent("mover", {
 *   doc: "Moves the Entity along the ground with the move Axis.",
 *   fields: { speed: field.number({ default: 3, min: 0, unit: "m/s" }) },
 * });
 * ```
 */
export function defineComponent<const N extends string, const F extends Fields>(
  name: N,
  options: ComponentOptions<F>,
): ComponentDefinition<N, F> {
  assertValidName("Component", name);
  checkFields(options.fields, name);
  const formerNames = [...(options.formerNames ?? [])];
  for (const formerName of formerNames) assertValidName("Component", formerName);
  const version = options.version ?? 1;
  const migrations = [...(options.migrations ?? [])];
  checkComponentMigrations(name, version, migrations);
  return {
    kind: "component",
    name,
    doc: options.doc,
    fields: options.fields,
    visual: options.visual ?? false,
    version,
    migrations,
    authored: options.authored ?? true,
    persist: options.persist ?? true,
    formerNames,
  };
}

/** Data type of a Component definition: `ComponentData<typeof Mover>`. */
export type ComponentData<D extends ComponentDefinition> = FieldsData<D["fields"]>;
