/**
 * The seed hierarchy (PROC-03; M11 contract §4): `worldSeed → chunkKey → generator → object` on
 * top of core `deriveSeed`. C# `ToyArtEngine.Server.Generation.SeedHierarchy` derives the same
 * Seeds from the same parts (shared vectors in `schemas/fixtures/seed-hierarchy.json`).
 *
 * @module
 */

import { deriveSeed, type Seed } from "@toyart/core";

/** The Seed of one Chunk of a world: `deriveSeed(worldSeed, "chunk", chunk.x, chunk.z)`. */
export function chunkSeed(
  worldSeed: Seed,
  chunk: { readonly x: number; readonly z: number },
): Seed {
  return deriveSeed(worldSeed, "chunk", chunk.x, chunk.z);
}

/**
 * The Seed of one Generator under `parent`: `deriveSeed(parent, "generator", name)`. `generator`
 * is the Generator name without its version, so a Generator Version bump does not reshuffle
 * unrelated Seeds.
 */
export function generatorSeed(parent: Seed, generator: string): Seed {
  return deriveSeed(parent, "generator", generator);
}

/** The Seed of one object: `deriveSeed(parent, "object", index)`; a safe integer or a Stable ID. */
export function objectSeed(parent: Seed, index: number | string): Seed {
  return deriveSeed(parent, "object", index);
}

/** The Seed of one Recipe step: `deriveSeed(parent, "step", stepId)`. */
export function stepSeed(parent: Seed, stepId: string): Seed {
  return deriveSeed(parent, "step", stepId);
}

/** The Seed that samples one `[min, max]` range param: `deriveSeed(parent, "param", name)`. */
export function paramSeed(parent: Seed, param: string): Seed {
  return deriveSeed(parent, "param", param);
}

/**
 * The Seed of variant `variant` of a placed Recipe:
 * `deriveSeed(parent, "variant", recipeName, variant)`.
 */
export function variantSeed(parent: Seed, recipeName: string, variant: number): Seed {
  return deriveSeed(parent, "variant", recipeName, variant);
}
