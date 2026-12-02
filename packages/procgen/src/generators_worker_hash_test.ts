/**
 * Exit criterion 2 (worker half; M11 contract §7, §16): every mesh and points Generator and every
 * shipped Generator Preset gives the same output inline and through a 1-worker Generation Pool
 * running the default worker entry, and so does a recipe job of a small step Recipe.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGeneratorRegistry } from "./generator_registry.ts";
import { MESH_GENERATORS } from "./generators/mesh_generators.ts";
import type { GeneratedMesh } from "./mesh/mesh_data.ts";
import { hashGeneratedMesh } from "./mesh/mesh_hash.ts";
import type { RecipeDocument, RecipeOutput, ScatterPoints } from "./recipes/recipe_document.ts";
import { createRecipeLibrary } from "./recipes/recipe_library.ts";
import { resolveRecipe } from "./recipes/resolve_params.ts";
import { DEFAULT_RECIPE_SIZE, runRecipe } from "./recipes/run_recipe.ts";
import { SHIPPED_RECIPES } from "./recipes/shipped_presets.ts";
import { SHIPPED_GENERATORS } from "./shipped_generators.ts";
import type { GenerationJob, GenerationResult } from "./worker/generation_job.ts";
import { createGenerationPool } from "./worker/generation_pool.ts";

const generators = createGeneratorRegistry(SHIPPED_GENERATORS);
const SEEDS = [1, 42, 4294967295];

/** A hash of a mesh, or the exact bytes of scatter points, for comparing outputs. */
function fingerprint(output: unknown): string {
  if (typeof output === "object" && output !== null && "parts" in output) {
    return hashGeneratedMesh(output as GeneratedMesh);
  }
  const points = output as ScatterPoints;
  return JSON.stringify({ positions: [...points.positions], ranks: [...points.ranks] });
}

function generatorOutput(result: GenerationResult): unknown {
  assertEquals(result.kind, "generator");
  return (result as Extract<GenerationResult, { kind: "generator" }>).output;
}

/** Every mesh hash and every batch array of a Recipe output, in order. */
function recipeFingerprint(output: RecipeOutput): unknown {
  return {
    meshes: output.meshes.map(({ key, mesh }) => [key, hashGeneratedMesh(mesh)]),
    batches: output.batches.map((batch) => ({
      meshKey: batch.meshKey,
      transforms: [...batch.transforms],
      tints: [...batch.tints],
      ranks: [...batch.ranks],
      radius: batch.radius,
    })),
    data: Object.keys(output.data),
  };
}

/** A small village: trees and boulders on scatter points, then a meadow that avoids them. */
const SMALL_VILLAGE: RecipeDocument = {
  type: "recipe",
  formatVersion: 1,
  name: "village.worker-test",
  doc: "Test: trees and rocks, then grass and flowers avoiding them.",
  tags: ["test"],
  generator: null,
  generatorVersion: null,
  extends: null,
  seed: null,
  params: {},
  steps: [
    {
      id: "trees",
      side: "cosmetic",
      generator: "decorScatter",
      generatorVersion: 1,
      params: { minDistance: 4, margin: 1 },
      input: { points: null, avoid: [] },
      place: [
        { recipe: "tree.lollipop", weight: 2, variants: 2, variation: {} },
        { recipe: "rock.boulder", weight: 1, variants: 1, variation: {} },
      ],
    },
    {
      id: "meadow",
      side: "cosmetic",
      generator: "decorScatter",
      generatorVersion: 1,
      params: { minDistance: 0.8, clumping: 0.3 },
      input: { points: null, avoid: ["trees"] },
      place: [
        { recipe: "grass.tuft", weight: 4, variants: 3, variation: {} },
        { recipe: "flower.daisy", weight: 1, variants: 2, variation: {} },
      ],
    },
  ],
};

Deno.test("mesh Generators and shipped presets hash the same inline and in the default worker", async () => {
  const pool = createGenerationPool({ size: 1, generators });
  const library = createRecipeLibrary(SHIPPED_RECIPES);
  try {
    for (const generator of MESH_GENERATORS) {
      for (const seed of SEEDS) {
        const inline = generators.run(generator.name, seed, {});
        const job: GenerationJob = {
          kind: "generator",
          generator: generator.name,
          seed,
          params: {},
        };
        const fromWorker = generatorOutput(await pool.run(job));
        assertEquals(fingerprint(fromWorker), fingerprint(inline), `${generator.id} seed ${seed}`);
      }
    }
    for (const recipe of SHIPPED_RECIPES) {
      for (const seed of SEEDS) {
        const resolved = resolveRecipe(library, generators, recipe.name, { seed });
        const input = { size: DEFAULT_RECIPE_SIZE, avoid: [], recipes: resolved.recipes };
        const inline = generators.run(resolved.generator, seed, resolved.params, input);
        const job: GenerationJob = {
          kind: "generator",
          generator: resolved.generator,
          seed,
          params: resolved.params,
          input,
        };
        const fromWorker = generatorOutput(await pool.run(job));
        assertEquals(fingerprint(fromWorker), fingerprint(inline), `${recipe.name} seed ${seed}`);
      }
    }
  } finally {
    pool.dispose();
  }
});

Deno.test("a step Recipe job gives the same output inline and in the default worker", async () => {
  const pool = createGenerationPool({ size: 1, generators });
  const library = createRecipeLibrary([...SHIPPED_RECIPES, SMALL_VILLAGE]);
  const input = { size: { x: 16, y: 16 }, avoid: [] };
  const placed = new Set<string>();
  try {
    for (const seed of SEEDS) {
      const inline = runRecipe({ library, generators }, SMALL_VILLAGE.name, { seed, input });
      const job: GenerationJob = {
        kind: "recipe",
        recipe: SMALL_VILLAGE.name,
        seed,
        overrides: {},
        input,
        recipes: library.closure(SMALL_VILLAGE.name),
      };
      const result = await pool.run(job);
      assertEquals(result.kind, "recipe");
      const fromWorker = (result as Extract<GenerationResult, { kind: "recipe" }>).output;
      assertEquals(recipeFingerprint(fromWorker), recipeFingerprint(inline), `seed ${seed}`);
      for (const { key } of inline.meshes) placed.add(key.split("#")[0]);
    }
    assertEquals([...placed].sort(), [
      "flower.daisy",
      "grass.tuft",
      "rock.boulder",
      "tree.lollipop",
    ]);
  } finally {
    pool.dispose();
  }
});
