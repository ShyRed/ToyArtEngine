/**
 * Style Preset rules added in M03 (contract §3.1, §3.2), reported as TAE4001 problems by
 * `validateStylePreset` next to the schema and the M01 rules:
 *
 * - `microDetail.recipe` is the family's `FAMILY_DETAIL_RECIPE` or "none"; `metalness <= 0.3`;
 * - `specularWeight`, `glazePooling`, `outline.huePull` in [0, 1]; `locomotion.fullSpeed > 0`;
 * - `fog.near < fog.far`; `sky.sun.sizeDeg` in [0, 20]; `squashClamp[0] <= 1 <= squashClamp[1]`;
 * - every StyleColor resolves against the preset's own palette.
 *
 * `rim.mask[0] < rim.mask[1]` (an ascending range) and SquashFeel durations >= 0 (`min: 0`) are
 * schema rules already. Reads defensively: a bad shape is the schema layer's problem, not reported twice here.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { FAMILY_DETAIL_RECIPE, MATERIAL_FAMILIES } from "./families.ts";
import { PALETTE_KEYS } from "./style_color.ts";
import { STYLE_LAYOUT } from "./vector/style_layout.ts";

const HEX = /^#[0-9A-Fa-f]{6}$/;
/** Painted metal at most (principles.md §5). */
const MAX_METALNESS = 0.3;
const MAX_SUN_SIZE_DEG = 20;

/** Appends every M03 rule problem of `preset` to `problems`. */
export function m03RuleProblems(
  preset: Record<string, unknown>,
  problems: ValidationProblem[],
): void {
  materialRules(preset, problems);
  ratio(preset, "outline.huePull", problems);
  positive(preset, "animation.locomotion.fullSpeed", problems);
  ascending("fog.near", read(preset, "fog.near"), read(preset, "fog.far"), problems);
  between(preset, "sky.sun.sizeDeg", 0, MAX_SUN_SIZE_DEG, problems);
  squashRules(preset, problems);
  styleColorRules(preset, problems);
}

function materialRules(preset: Record<string, unknown>, problems: ValidationProblem[]): void {
  for (const family of MATERIAL_FAMILIES) {
    const base = `materials.${family}`;
    const recipe = read(preset, `${base}.microDetail.recipe`);
    const expected = FAMILY_DETAIL_RECIPE[family];
    if (typeof recipe === "string" && recipe !== expected && recipe !== "none") {
      problems.push({
        path: `${base}.microDetail.recipe`,
        message: `The ${family} family's detail recipe is "${expected}" (or "none").`,
        expected: `"${expected}" | "none"`,
        received: JSON.stringify(recipe),
      });
    }
    between(preset, `${base}.metalness`, 0, MAX_METALNESS, problems);
    ratio(preset, `${base}.specularWeight`, problems);
    ratio(preset, `${base}.glazePooling`, problems);
  }
}

function squashRules(preset: Record<string, unknown>, problems: ValidationProblem[]): void {
  const low = read(preset, "animation.squashClamp.0");
  const high = read(preset, "animation.squashClamp.1");
  if (typeof low === "number" && typeof high === "number" && !(low <= 1 && 1 <= high)) {
    problems.push({
      path: "animation.squashClamp",
      message: "The squash clamp must include 1 (no squash).",
      expected: "[<= 1, >= 1]",
      received: `[${low}, ${high}]`,
    });
  }
}

/** Every StyleColor field must be a hex, a palette key or a slot of the preset's own palette. */
function styleColorRules(preset: Record<string, unknown>, problems: ValidationProblem[]): void {
  const palette = read(preset, "palette");
  const slots = read(preset, "palette.slots");
  if (!isRecord(palette) || !isRecord(slots)) return;
  for (const path of STYLE_LAYOUT.colorRefs) {
    const color = read(preset, path);
    if (typeof color !== "string" || HEX.test(color)) continue;
    if ((PALETTE_KEYS as readonly string[]).includes(color) || Object.hasOwn(slots, color)) {
      continue;
    }
    problems.push({
      path,
      message: `The Style Color "${color}" names no palette key or slot of this preset's palette.`,
      expected: "#RRGGBB, a palette key or a palette slot id",
      received: JSON.stringify(color),
    });
  }
}

function ratio(preset: Record<string, unknown>, path: string, problems: ValidationProblem[]): void {
  between(preset, path, 0, 1, problems);
}

function between(
  preset: Record<string, unknown>,
  path: string,
  min: number,
  max: number,
  problems: ValidationProblem[],
): void {
  const value = read(preset, path);
  if (typeof value === "number" && !(value >= min && value <= max)) {
    problems.push({
      path,
      message: `Must be in [${min}, ${max}].`,
      expected: `${min}..${max}`,
      received: String(value),
    });
  }
}

function positive(
  preset: Record<string, unknown>,
  path: string,
  problems: ValidationProblem[],
): void {
  const value = read(preset, path);
  if (typeof value === "number" && !(value > 0)) {
    problems.push({
      path,
      message: "Must be greater than 0.",
      expected: "> 0",
      received: String(value),
    });
  }
}

function ascending(
  path: string,
  low: unknown,
  high: unknown,
  problems: ValidationProblem[],
): void {
  if (typeof low === "number" && typeof high === "number" && !(low < high)) {
    problems.push({
      path,
      message: "The first value must be less than the second.",
      expected: `< ${high}`,
      received: String(low),
    });
  }
}

function read(root: unknown, path: string): unknown {
  let value = root;
  for (const segment of path.split(".")) {
    if (typeof value !== "object" || value === null) return undefined;
    value = (value as Record<string, unknown>)[segment];
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
