/**
 * The model of the Generation section's override rows (M12 §14): one group per step of the Level's
 * step Recipe, keyed `<stepId>.<param>`.
 *
 * - Cosmetic steps: the M11 rows (`stepOverrideRows`) from the Generator registry's schema.
 * - Critical steps: rows from the critical catalog (integer and number as sliders with min and max,
 *   boolean, enum, string; `json` params are not shown). Without the catalog the rows come from the
 *   step's params and the Level's overrides, read-only.
 *
 * Each row shows the effective value: the override, else the step's param, else the default.
 *
 * @module
 */

import type { FieldDef, Fields } from "@toyart/core";
import type { GeneratorRegistry, RecipeLibrary, RecipeStep } from "@toyart/procgen";
import type { CriticalCatalog, CriticalParamInfo } from "./critical_catalog.ts";
import type { LevelRecipeOverrideValue, LevelRecipeSetting } from "./level_recipe_setting.ts";
import {
  type OverrideRow,
  stepOverrideRows,
  type TypedOverride,
} from "../recipes/override_rows.ts";

/** The input a row is edited with. */
export type GenerationRowControl = "slider" | "number" | "checkbox" | "select" | "text";

/** One override row. */
export interface GenerationRow {
  /** The override key `<stepId>.<param>`. */
  readonly key: string;
  readonly param: string;
  readonly side: "cosmetic" | "critical";
  readonly control: GenerationRowControl;
  readonly doc: string;
  /** Slider bounds (control "slider"). */
  readonly min?: number;
  readonly max?: number;
  /** True when only whole numbers are valid. */
  readonly integer?: boolean;
  /** Unit of a critical number param ("m", "deg", "%"). */
  readonly unit?: string;
  /** Options of a select. */
  readonly values?: readonly string[];
  /** The effective value: the override, else the step's param, else the default. */
  readonly value: unknown;
  readonly overridden: boolean;
  /** True when the row cannot be changed (critical rows without the catalog). */
  readonly readOnly: boolean;
}

/** The rows of one step. */
export interface GenerationGroup {
  readonly stepId: string;
  readonly side: "cosmetic" | "critical";
  readonly generator: string;
  readonly rows: readonly GenerationRow[];
  /** Why rows are missing or read-only, when they are. */
  readonly note?: string;
}

/** What {@link generationGroups} reads. */
export interface GenerationRowsInput {
  readonly library: RecipeLibrary;
  readonly generators: GeneratorRegistry | null;
  /** The critical catalog, or null when it is unavailable or still loading. */
  readonly catalog: CriticalCatalog | null;
  readonly setting: LevelRecipeSetting;
}

/** The names of the Recipes with steps (step Recipes), sorted: the Recipe select's options. */
export function stepRecipeNames(library: RecipeLibrary): string[] {
  return library.list().filter((summary) => summary.steps > 0).map((summary) => summary.name);
}

/** The control of a Generator schema field. */
function fieldControl(def: FieldDef): GenerationRowControl {
  switch (def.kind) {
    case "boolean":
      return "checkbox";
    case "enum":
      return "select";
    case "string":
      return "text";
    default:
      return def.kind === "number" || def.kind === "integer"
        ? def.min !== undefined && def.max !== undefined ? "slider" : "number"
        : "text";
  }
}

/** A cosmetic row from the M11 override row. */
function cosmeticRow(row: OverrideRow): GenerationRow {
  const def = row.def;
  const numeric = def.kind === "number" || def.kind === "integer";
  return {
    key: row.key,
    param: row.param,
    side: "cosmetic",
    control: fieldControl(def),
    doc: def.doc ?? "",
    ...(numeric && def.min !== undefined ? { min: def.min } : {}),
    ...(numeric && def.max !== undefined ? { max: def.max } : {}),
    ...(def.kind === "integer" ? { integer: true } : {}),
    ...(def.kind === "enum" ? { values: def.values } : {}),
    value: row.value,
    overridden: row.overridden,
    readOnly: false,
  };
}

/** The control of a critical param. */
function paramControl(param: CriticalParamInfo): GenerationRowControl {
  switch (param.kind) {
    case "boolean":
      return "checkbox";
    case "enum":
      return "select";
    case "string":
      return "text";
    default:
      return param.min !== undefined && param.max !== undefined ? "slider" : "number";
  }
}

/** The control of a value whose param is unknown (read-only rows). */
function valueControl(value: unknown): GenerationRowControl {
  if (typeof value === "boolean") return "checkbox";
  return typeof value === "number" ? "number" : "text";
}

/** The overrides as the M11 rows read them (`{ kind, value }`). */
function typedOverrides(
  overrides: Readonly<Record<string, LevelRecipeOverrideValue>>,
): Record<string, TypedOverride> {
  const typed: Record<string, TypedOverride> = {};
  for (const [key, value] of Object.entries(overrides)) {
    const kind = typeof value === "boolean"
      ? "boolean"
      : typeof value === "number"
      ? "number"
      : "string";
    typed[key] = { kind, value };
  }
  return typed;
}

function cosmeticGroup(
  step: RecipeStep,
  generators: GeneratorRegistry | null,
  overrides: Readonly<Record<string, TypedOverride>>,
): GenerationGroup {
  const base = { stepId: step.id, side: "cosmetic" as const, generator: step.generator };
  if (generators === null || !generators.has(step.generator)) {
    return { ...base, rows: [], note: `Generator "${step.generator}" is not registered.` };
  }
  const fields = generators.get(step.generator).params as Fields;
  return {
    ...base,
    rows: stepOverrideRows(fields, step.params, step.id, overrides).map(cosmeticRow),
  };
}

/** Read-only rows of a critical step: its params and the Level's overrides of the step. */
function readOnlyRows(step: RecipeStep, setting: LevelRecipeSetting): GenerationRow[] {
  const prefix = `${step.id}.`;
  const params = new Set(Object.keys(step.params));
  for (const key of Object.keys(setting.overrides)) {
    if (key.startsWith(prefix)) params.add(key.slice(prefix.length));
  }
  return [...params].sort().map((param) => {
    const key = prefix + param;
    const overridden = Object.hasOwn(setting.overrides, key);
    const value = overridden ? setting.overrides[key] : step.params[param];
    return {
      key,
      param,
      side: "critical",
      control: valueControl(value),
      doc: "",
      value,
      overridden,
      readOnly: true,
    };
  });
}

function criticalGroup(
  step: RecipeStep,
  catalog: CriticalCatalog | null,
  setting: LevelRecipeSetting,
): GenerationGroup {
  const base = { stepId: step.id, side: "critical" as const, generator: step.generator };
  const info = catalog?.get(step.generator);
  if (info === undefined) {
    const note = catalog === null
      ? "The critical catalog is unavailable: values are read-only."
      : `The Game server has no Critical Generator "${step.generator}".`;
    return { ...base, rows: readOnlyRows(step, setting), note };
  }
  const rows: GenerationRow[] = [];
  for (const param of info.params) {
    if (param.kind === "json") continue;
    const key = `${step.id}.${param.name}`;
    const overridden = Object.hasOwn(setting.overrides, key);
    const value = overridden
      ? setting.overrides[key]
      : Object.hasOwn(step.params, param.name)
      ? step.params[param.name]
      : param.default;
    rows.push({
      key,
      param: param.name,
      side: "critical",
      control: paramControl(param),
      doc: param.doc,
      ...(param.min !== undefined ? { min: param.min } : {}),
      ...(param.max !== undefined ? { max: param.max } : {}),
      ...(param.kind === "integer" ? { integer: true } : {}),
      ...(param.unit !== undefined ? { unit: param.unit } : {}),
      ...(param.values !== undefined ? { values: param.values } : {}),
      value,
      overridden,
      readOnly: false,
    });
  }
  return { ...base, rows };
}

/**
 * The override groups of the setting's Recipe, one per step in step order; empty for an unknown
 * Recipe (the Problems panel reports TAE7918) or a single-Generator Recipe.
 */
export function generationGroups(input: GenerationRowsInput): GenerationGroup[] {
  const { library, setting } = input;
  if (!library.has(setting.name)) return [];
  const overrides = typedOverrides(setting.overrides);
  return library.get(setting.name).steps.map((step) =>
    step.side === "critical"
      ? criticalGroup(step, input.catalog, setting)
      : cosmeticGroup(step, input.generators, overrides)
  );
}

/** The side of override `key`'s step in Recipe `name`: undefined when either is unknown. */
export function overrideSide(
  library: RecipeLibrary,
  name: string,
  key: string,
): "cosmetic" | "critical" | undefined {
  if (!library.has(name)) return undefined;
  const stepId = key.slice(0, key.indexOf("."));
  return library.get(name).steps.find((step) => step.id === stepId)?.side;
}
