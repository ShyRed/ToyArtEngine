/**
 * The model of the `recipe.overrides` inspector (EDT-09, M11 contract §13.3): the tunable params of
 * a Recipe, grouped, with the value each one has now and the override key (§6.4) a change writes.
 *
 * - Single-Generator Recipe: one group with the Generator's params, resolved with the seed and the
 *   overrides (`resolveRecipe`).
 * - Step Recipe: a group "Step <id>" per step (key `<stepId>.<param>`) and a group per placed Recipe
 *   (key `<recipeName>.<param>`), in first-placement order.
 *
 * Tunable params are the number, integer, boolean, enum and string fields; an override is typed
 * `{ kind: "number" | "string" | "boolean", value }` (the `recipe` Component's variant).
 *
 * @module
 */

import { createData, type FieldDef, type Fields } from "@toyart/core";
import type { GeneratorRegistry, RecipeLibrary } from "@toyart/procgen";
import { resolveRecipe } from "@toyart/procgen/generators";

/** The value kinds of the `recipe` Component's override variant. */
export type OverrideKind = "number" | "string" | "boolean";

/** One override as the `recipe` Component stores it. */
export interface TypedOverride {
  readonly kind: OverrideKind;
  readonly value: number | string | boolean;
}

/** One tunable param. */
export interface OverrideRow {
  /** The override key (`param`, `<stepId>.<param>` or `<recipeName>.<param>`). */
  readonly key: string;
  /** The param name. */
  readonly param: string;
  readonly def: FieldDef;
  readonly kind: OverrideKind;
  /** The value shown: the override, else the resolved value. */
  readonly value: unknown;
  readonly overridden: boolean;
}

/** One titled group of rows. */
export interface OverrideGroup {
  readonly title: string;
  readonly rows: readonly OverrideRow[];
}

/** The override kind of a tunable field, or null for fields that cannot be overridden. */
export function overrideKindOf(def: FieldDef): OverrideKind | null {
  switch (def.kind) {
    case "number":
    case "integer":
      return "number";
    case "boolean":
      return "boolean";
    case "enum":
    case "string":
      return "string";
    default:
      return null;
  }
}

/** A `[min, max]` range param shown by its midpoint (integers rounded); other values unchanged. */
function shownValue(def: FieldDef, value: unknown): unknown {
  if (!Array.isArray(value) || value.length !== 2) return value;
  const middle = (Number(value[0]) + Number(value[1])) / 2;
  return def.kind === "integer" ? Math.round(middle) : middle;
}

/** The rows of `fields` with `values`, keyed by `prefix` + param. */
function rowsOf(
  fields: Fields,
  values: Readonly<Record<string, unknown>>,
  prefix: string,
  overrides: Readonly<Record<string, TypedOverride>>,
): OverrideRow[] {
  const rows: OverrideRow[] = [];
  for (const [param, def] of Object.entries(fields)) {
    const kind = overrideKindOf(def);
    if (kind === null) continue;
    const key = `${prefix}${param}`;
    const override = overrides[key];
    rows.push({
      key,
      param,
      def,
      kind,
      value: override === undefined ? shownValue(def, values[param]) : override.value,
      overridden: override !== undefined,
    });
  }
  return rows;
}

/** Plain override values scoped to `prefix` (`"<prefix>.<param>"` keys, prefix "" = plain keys). */
function scoped(
  overrides: Readonly<Record<string, TypedOverride>>,
  prefix: string,
): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const [key, override] of Object.entries(overrides)) {
    const dot = key.lastIndexOf(".");
    const keyPrefix = dot < 0 ? "" : key.slice(0, dot);
    if (keyPrefix === prefix) values[key.slice(dot + 1)] = override.value;
  }
  return values;
}

/** resolveRecipe with the overrides, or without them when they do not resolve (shown as typed). */
function resolvedParams(
  library: RecipeLibrary,
  generators: GeneratorRegistry,
  name: string,
  seed: number,
  overrides: Record<string, unknown>,
): Readonly<Record<string, unknown>> {
  try {
    return resolveRecipe(library, generators, name, { seed, overrides }).params;
  } catch {
    return resolveRecipe(library, generators, name, { seed }).params;
  }
}

/**
 * The rows of one Recipe step (keys `<stepId>.<param>`): each value is the override, else the
 * step's param, else the Generator default (a `[min, max]` range shows its midpoint). Also used by
 * the Level settings' Generation section (M12 §14) for cosmetic steps.
 */
export function stepOverrideRows(
  fields: Fields,
  stepParams: Readonly<Record<string, unknown>>,
  stepId: string,
  overrides: Readonly<Record<string, TypedOverride>>,
): OverrideRow[] {
  const values = { ...createData(fields), ...stepParams, ...scoped(overrides, stepId) };
  return rowsOf(fields, values, `${stepId}.`, overrides);
}

/**
 * The groups of tunable params of Recipe `name` with `overrides` applied. Values of step params are
 * their defaults, the step's params and the overrides (a `[min, max]` range shows its midpoint);
 * placed Recipes are resolved with `seed` (each placed variant has its own seed when generated).
 * Unknown Recipes and Generators throw TAE7905 and TAE7901.
 */
export function overrideGroups(
  library: RecipeLibrary,
  generators: GeneratorRegistry,
  name: string,
  seed: number,
  overrides: Readonly<Record<string, TypedOverride>>,
): OverrideGroup[] {
  const document = library.get(name);
  if (document.generator !== null) {
    const fields = generators.get(document.generator).params as Fields;
    const values = resolvedParams(library, generators, name, seed, scoped(overrides, ""));
    return [{ title: document.generator, rows: rowsOf(fields, values, "", overrides) }];
  }
  const groups: OverrideGroup[] = [];
  const placed: string[] = [];
  for (const step of document.steps) {
    const fields = generators.get(step.generator).params as Fields;
    groups.push({
      title: `Step ${step.id}`,
      rows: stepOverrideRows(fields, step.params, step.id, overrides),
    });
    for (const placement of step.place) {
      if (!placed.includes(placement.recipe)) placed.push(placement.recipe);
    }
  }
  for (const recipe of placed) {
    const generator = library.get(recipe).generator;
    if (generator === null) continue;
    const fields = generators.get(generator).params as Fields;
    const values = resolvedParams(library, generators, recipe, seed, scoped(overrides, recipe));
    groups.push({ title: recipe, rows: rowsOf(fields, values, `${recipe}.`, overrides) });
  }
  return groups;
}
