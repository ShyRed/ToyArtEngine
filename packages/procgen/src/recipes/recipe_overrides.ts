/**
 * Override keys of a Recipe run (M11 contract §6.4): `"param"` (a single-Generator Recipe),
 * `"<stepId>.<param>"` (a step's params) and `"<recipeName>.<param>"` (that Recipe wherever it is
 * placed inside this one), and the conversion of the `recipe` Component's typed overrides.
 *
 * @module
 */

import type { ComponentData } from "@toyart/core";
import type { RecipeComponent } from "../recipe_component.ts";

/** Overrides sorted by target. */
export interface SplitOverrides {
  /** Plain `"param"` keys. */
  readonly plain: Readonly<Record<string, unknown>>;
  /** `"<prefix>.<param>"` keys by prefix (a step id or a Recipe name). */
  readonly scoped: ReadonlyMap<string, Readonly<Record<string, unknown>>>;
}

/**
 * Splits override keys at their last dot: no dot is a plain param, otherwise the part before the
 * last dot is a step id or a Recipe name (Recipe names contain dots, params never do).
 */
export function splitOverrides(overrides: Readonly<Record<string, unknown>>): SplitOverrides {
  const plain: Record<string, unknown> = {};
  const scoped = new Map<string, Record<string, unknown>>();
  for (const [key, value] of Object.entries(overrides)) {
    const dot = key.lastIndexOf(".");
    if (dot < 0) {
      plain[key] = value;
      continue;
    }
    const prefix = key.slice(0, dot);
    let target = scoped.get(prefix);
    if (target === undefined) scoped.set(prefix, target = {});
    target[key.slice(dot + 1)] = value;
  }
  return { plain, scoped };
}

/** The overrides scoped to `prefix` (a step id or a Recipe name), or an empty record. */
export function overridesFor(
  split: SplitOverrides,
  prefix: string,
): Readonly<Record<string, unknown>> {
  return split.scoped.get(prefix) ?? {};
}

/** The `recipe` Component's typed overrides as plain values: `{ kind, value }` → `value`. */
export function overridesOf(
  component: Pick<ComponentData<typeof RecipeComponent>, "overrides">,
): Record<string, unknown> {
  const plain: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(component.overrides)) plain[key] = entry.value;
  return plain;
}
