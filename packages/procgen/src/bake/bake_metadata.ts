/**
 * Bake Metadata (PROC-17; M11 contract §14.2): the Recipe, Generator Version, seed, resolved
 * params and mesh hash stored in a baked GLB's `asset.extras.toyart.bake`.
 *
 * @module
 */

import type { Seed } from "@toyart/core";
import { procgenErrors } from "../procgen_errors.ts";
import type { RecipeDocument } from "../recipes/recipe_document.ts";

/** What a baked GLB records so it can be regenerated without the Project. */
export interface BakeMetadata {
  readonly recipe: string;
  readonly generator: string;
  readonly generatorVersion: number;
  readonly seed: Seed;
  /** The resolved params (after ranges and overrides). */
  readonly params: Readonly<Record<string, unknown>>;
  /** The Recipe documents in its closure, so a bake regenerates without the Project. */
  readonly recipes: readonly RecipeDocument[];
  /** hashGeneratedMesh of the baked mesh. */
  readonly meshHash: string;
  readonly procgenVersion: string;
}

/** GLB magic ("glTF"), version and chunk types. */
export const GLB = {
  magic: 0x46546c67,
  version: 2,
  json: 0x4e4f534a,
  bin: 0x004e4942,
} as const;

/** Reads `asset.extras.toyart.bake`; TAE7914 when the GLB or the metadata is missing or malformed. */
export function readBakeMetadata(glb: Uint8Array, file = "GLB"): BakeMetadata {
  const fail = (reason: string): never => {
    throw procgenErrors.invalidBakeMetadata({ file, reason });
  };
  if (glb.byteLength < 20) fail("too short for a GLB");
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  if (view.getUint32(0, true) !== GLB.magic) fail("not a GLB (bad magic)");
  if (view.getUint32(4, true) !== GLB.version) fail("not a glTF 2.0 GLB");
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== GLB.json || 20 + jsonLength > glb.byteLength) {
    fail("the first chunk is not JSON");
  }
  let gltf: unknown;
  try {
    gltf = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLength)));
  } catch (error) {
    fail(`the JSON chunk does not parse (${(error as Error).message})`);
  }
  const bake = pick(pick(pick(pick(gltf, "asset"), "extras"), "toyart"), "bake");
  if (bake === undefined) return fail("asset.extras.toyart.bake is missing");
  return checkMetadata(bake, fail);
}

function pick(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  return Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;
}

function checkMetadata(value: unknown, fail: (reason: string) => never): BakeMetadata {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return fail("asset.extras.toyart.bake is not an object");
  }
  const m = value as Record<string, unknown>;
  const problems: string[] = [];
  for (const key of ["recipe", "generator", "meshHash", "procgenVersion"]) {
    if (typeof m[key] !== "string" || m[key] === "") problems.push(`${key} is not a string`);
  }
  if (!Number.isInteger(m.generatorVersion) || (m.generatorVersion as number) < 1) {
    problems.push("generatorVersion is not an integer >= 1");
  }
  const seed = m.seed as number;
  if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) {
    problems.push("seed is not a uint32");
  }
  if (typeof m.params !== "object" || m.params === null || Array.isArray(m.params)) {
    problems.push("params is not an object");
  }
  if (!Array.isArray(m.recipes)) problems.push("recipes is not a list");
  if (typeof m.meshHash === "string" && !/^[0-9a-f]{16}$/.test(m.meshHash)) {
    problems.push("meshHash is not 16 hex digits");
  }
  if (problems.length > 0) fail(problems.join("; "));
  return {
    recipe: m.recipe as string,
    generator: m.generator as string,
    generatorVersion: m.generatorVersion as number,
    seed,
    params: m.params as Record<string, unknown>,
    recipes: m.recipes as RecipeDocument[],
    meshHash: m.meshHash as string,
    procgenVersion: m.procgenVersion as string,
  };
}
