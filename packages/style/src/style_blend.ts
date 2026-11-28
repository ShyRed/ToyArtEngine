/**
 * Preset Blend helpers shared by spec resolution and the style stack (M03 contract §4.2).
 *
 * @module
 */

import { styleErrors } from "./style_errors.ts";
import type { StyleOverride } from "./style_preset.ts";
import type { StyleBlendSpec } from "./style_spec.ts";

/** True when `spec` is a `{ blend, overrides? }` object. */
export function isStyleBlendSpec(spec: unknown): spec is StyleBlendSpec {
  return typeof spec === "object" && spec !== null && "blend" in spec;
}

/**
 * Normalized blend weights by preset id (TAE4005 for an empty blend, a negative or non-finite
 * weight, or a zero sum). Key order is kept.
 */
export function normalizeBlend(blend: Readonly<Record<string, number>>): Record<string, number> {
  const entries = typeof blend === "object" && blend !== null ? Object.entries(blend) : [];
  if (entries.length === 0) throw styleErrors.invalidStyleBlend({ detail: "blend is empty" });
  let sum = 0;
  for (const [id, weight] of entries) {
    if (typeof weight !== "number" || !Number.isFinite(weight) || weight < 0) {
      throw styleErrors.invalidStyleBlend({ detail: `weight of "${id}" is ${String(weight)}` });
    }
    sum += weight;
  }
  if (sum <= 0) throw styleErrors.invalidStyleBlend({ detail: "the weights sum to 0" });
  return Object.fromEntries(entries.map(([id, weight]) => [id, weight / sum]));
}

/** The overrides of a blend spec as an array. */
export function overridesOf(spec: StyleBlendSpec): readonly StyleOverride[] {
  const overrides = spec.overrides;
  if (overrides === undefined) return [];
  return Array.isArray(overrides) ? overrides : [overrides as StyleOverride];
}
