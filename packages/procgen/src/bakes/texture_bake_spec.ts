/**
 * Texture Bake specs (M21 contract §11.1, PROC-33): which recipe, seed and params one bake uses,
 * their validation (TAE7963) and the cache key of the baked texture. Pure.
 *
 * @module
 */

import { procgenErrors } from "../procgen_errors.ts";
import {
  BAKE_RECIPE_INFO,
  BAKE_RECIPE_VERSIONS,
  BAKE_RECIPES,
  type BakeRecipeId,
} from "./bake_recipes.ts";

/** One Texture Bake: a recipe, a seed and optional params and tile size. */
export interface TextureBakeSpec {
  recipe: BakeRecipeId;
  seed: number;
  /** Recipe params (each recipe documents its own keys and ranges); unknown keys fail with TAE7963. */
  params?: Readonly<Record<string, number>>;
  /** Metres per texture tile (uv = 1 m). Default per recipe. */
  tileM?: number;
}

/** Largest metres per tile. */
const MAX_TILE_M = 16;
const SPEC_KEYS = ["recipe", "seed", "params", "tileM"];

/** `spec` as a TextureBakeSpec; throws TAE7963 listing every problem. Returns the same object. */
export function validateBakeSpec(spec: unknown): TextureBakeSpec {
  const problems = bakeSpecProblems(spec);
  if (problems.length > 0) {
    throw procgenErrors.invalidBakeSpec({ site: "Texture Bake", problems });
  }
  return spec as TextureBakeSpec;
}

/** Every problem of `spec` as a TextureBakeSpec (empty when valid). */
export function bakeSpecProblems(spec: unknown): string[] {
  if (!isRecord(spec)) return ["the spec must be an object"];
  const problems: string[] = [];
  for (const key of Object.keys(spec)) {
    if (!SPEC_KEYS.includes(key)) problems.push(`unknown field "${key}"`);
  }
  const recipe = spec.recipe;
  const known = typeof recipe === "string" && (BAKE_RECIPES as readonly string[]).includes(recipe);
  if (!known) {
    problems.push(`recipe ${JSON.stringify(recipe)} is not one of ${BAKE_RECIPES.join(", ")}`);
  }
  if (!Number.isInteger(spec.seed) || (spec.seed as number) < 0) {
    problems.push("seed must be a non-negative integer");
  }
  if (spec.tileM !== undefined) {
    const tileM = spec.tileM;
    if (typeof tileM !== "number" || !(tileM > 0 && tileM <= MAX_TILE_M)) {
      problems.push(`tileM must be a number in (0, ${MAX_TILE_M}]`);
    }
  }
  if (spec.params !== undefined) {
    if (!isRecord(spec.params)) problems.push("params must be an object of numbers");
    else if (known) paramProblems(recipe as BakeRecipeId, spec.params, problems);
  }
  return problems;
}

function paramProblems(
  recipe: BakeRecipeId,
  params: Readonly<Record<string, unknown>>,
  problems: string[],
): void {
  const ranges = BAKE_RECIPE_INFO[recipe].params;
  for (const [key, value] of Object.entries(params)) {
    const range = Object.hasOwn(ranges, key) ? ranges[key] : undefined;
    if (range === undefined) {
      problems.push(`"${recipe}" has no param "${key}" (${Object.keys(ranges).join(", ")})`);
    } else if (typeof value !== "number" || !(value >= range.min && value <= range.max)) {
      problems.push(`param "${key}" must be a number in [${range.min}, ${range.max}]`);
    }
  }
}

/**
 * The cache key of one baked texture: recipe and its version, seed, the params with every default
 * filled in (sorted), tile size, pixel size and backend. Two specs that bake the same pixels share
 * one key.
 */
export function bakeCacheKey(
  spec: TextureBakeSpec,
  sizePx: number,
  backend: "webgpu" | "webgl2",
): string {
  const info = BAKE_RECIPE_INFO[spec.recipe];
  const params = Object.keys(info.params).sort().map((key) =>
    `${key}=${spec.params?.[key] ?? info.params[key].default}`
  );
  const tileM = spec.tileM ?? info.tileM;
  const version = BAKE_RECIPE_VERSIONS[spec.recipe];
  return `bake:${spec.recipe}@${version}:${spec.seed}:${
    params.join(",")
  }:${tileM}m:${sizePx}px:${backend}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
