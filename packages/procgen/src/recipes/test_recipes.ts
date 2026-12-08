/**
 * Test support for Recipes and the Generation Pool: small fake Generators (a mesh Generator, a
 * points Generator named `decorScatter` so steps may `place` on it, and data Generators) and a
 * Recipe document builder. Not part of the public API; the worker test entry registers the same Generators.
 *
 * @module
 */

import { field, SeededRandom } from "@toyart/core";
import { defineGenerator, type Generator } from "../generator.ts";
import { type GeneratedMesh, neutralMeshDetail } from "../mesh/mesh_data.ts";
import type { RecipeDocument, RecipeInput, ScatterPoints } from "./recipe_document.ts";

/** A mesh Generator: one seeded quad `size` wide and `height` tall, one Palette Slot. */
export const testBlock: Generator = defineGenerator({
  name: "testBlock",
  version: 1,
  doc: "Test: a seeded quad.",
  output: "mesh",
  params: {
    size: field.number({ default: 1, min: 0.1, max: 10, unit: "m" }),
    height: field.number({ default: 2, min: 0.1, max: 10, unit: "m" }),
    segments: field.integer({ default: 2, min: 1, max: 8 }),
    slot: field.string({ default: "wood" }),
  },
  run(seed, params): GeneratedMesh {
    const random = new SeededRandom(seed);
    const half = params.size / 2;
    const top = params.height * (0.9 + 0.2 * random.float());
    const positions = new Float32Array([-half, 0, 0, half, 0, 0, half, top, 0, -half, top, 0]);
    const part = {
      positions,
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
      uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      slotIndices: new Uint8Array(4),
      shade: new Float32Array([1, 1, 1, 1]),
      sway: new Float32Array([0, 0, params.segments / 8, params.segments / 8]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
      slots: [params.slot],
      family: "wood",
      detail: neutralMeshDetail(4),
      bake: null,
    };
    return {
      parts: [part],
      sockets: [],
      bounds: { min: { x: -half, y: 0, z: 0 }, max: { x: half, y: top, z: 0 } },
    };
  },
}) as unknown as Generator;

/**
 * A points Generator: a `count` × `count` grid over the input area with seeded ranks, minus
 * points inside an avoid circle.
 */
export const testScatter: Generator = defineGenerator({
  name: "decorScatter",
  version: 1,
  doc: "Test: grid points with ranks.",
  output: "points",
  params: { count: field.integer({ default: 3, min: 1, max: 100 }) },
  run(seed, params, input: RecipeInput): ScatterPoints {
    const random = new SeededRandom(seed);
    const positions: number[] = [];
    const ranks: number[] = [];
    for (let row = 0; row < params.count; row++) {
      for (let column = 0; column < params.count; column++) {
        const x = ((column + 0.5) / params.count - 0.5) * input.size.x;
        const z = ((row + 0.5) / params.count - 0.5) * input.size.y;
        const rank = random.float();
        const avoided = input.avoid.some((shape) =>
          shape.kind === "circle" &&
          Math.hypot(shape.center.x - x, shape.center.y - z) < shape.radius
        );
        if (avoided) continue;
        positions.push(x, z);
        ranks.push(rank);
      }
    }
    return { positions: new Float32Array(positions), ranks: new Float32Array(ranks) };
  },
}) as unknown as Generator;

/** A data Generator that echoes its seed and params. */
export const testEcho: Generator = defineGenerator({
  name: "testEcho",
  version: 2,
  doc: "Test: echoes its seed and params.",
  params: { label: field.string({ default: "echo" }), kit: field.string({ default: "" }) },
  recipeParams: ["kit"],
  run: (seed, params, input: { recipes?: unknown }) => ({ seed, params, recipes: input.recipes }),
}) as unknown as Generator;

/** A data Generator that spins `spins` iterations (to keep a worker busy), then returns its seed. */
export const testSlow: Generator = defineGenerator({
  name: "testSlow",
  version: 1,
  doc: "Test: busy for a while.",
  params: { spins: field.integer({ default: 1000, min: 0, max: 1e9 }) },
  run(seed, params) {
    let value = seed;
    for (let i = 0; i < params.spins; i++) value = (Math.imul(value, 31) + i) >>> 0;
    return { seed, value };
  },
}) as unknown as Generator;

/** A Generator that always throws. */
export const testFail: Generator = defineGenerator({
  name: "testFail",
  version: 1,
  doc: "Test: throws.",
  params: {},
  run() {
    throw new Error("boom");
  },
}) as unknown as Generator;

/** The fake Generators whose names do not clash with a shipped Generator (pool and Plugin tests). */
export const TEST_GENERATORS: readonly Generator[] = [
  testBlock,
  testEcho,
  testSlow,
  testFail,
];

/**
 * Every fake Generator, the fake `decorScatter` included: a registry WITHOUT the shipped
 * Generators, so Recipe tests get exact grid points instead of Poisson-disc ones.
 */
export const RECIPE_TEST_GENERATORS: readonly Generator[] = [...TEST_GENERATORS, testScatter];

/** A complete single-Generator Recipe document with `fields` replaced. */
export function singleRecipe(
  name: string,
  generator: string,
  fields: Partial<RecipeDocument> = {},
): RecipeDocument {
  return {
    type: "recipe",
    formatVersion: 1,
    name,
    doc: `Test Recipe ${name}.`,
    tags: ["test"],
    generator,
    generatorVersion: 1,
    extends: null,
    seed: null,
    params: {},
    steps: [],
    ...fields,
  };
}

/** A complete step Recipe document. */
export function stepRecipe(
  name: string,
  steps: RecipeDocument["steps"],
  fields: Partial<RecipeDocument> = {},
): RecipeDocument {
  return {
    ...singleRecipe(name, "", { generator: null, generatorVersion: null, steps }),
    ...fields,
  };
}
