/**
 * Generated mesh LOD and low-detail runs (M13 §10.2, §8.3): `plant`, `rock` and `terrainDressing`
 * honour `input.lod` (fewer vertices per level, lod 0 unchanged), mesh keys carry the lod, and
 * `input.detail: "low"` runs only `terrainDressing` steps with lod 2.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { CriticalOutputData, TerrainField } from "@toyart/core";
import { dressingStep, terrainDressing } from "../critical/terrain_dressing_generator.ts";
import { createGeneratorRegistry } from "../generator_registry.ts";
import type { GeneratedMesh } from "../mesh/mesh_data.ts";
import { hashGeneratedMesh } from "../mesh/mesh_hash.ts";
import { plant } from "../plants/plant_generator.ts";
import { rock } from "../rocks/rock_generator.ts";
import { decorScatter } from "../scatter/decor_scatter_generator.ts";
import { createRecipeLibrary } from "./recipe_library.ts";
import { meshKeyOf } from "./recipe_output.ts";
import { runRecipe } from "./run_recipe.ts";
import { singleRecipe, stepRecipe } from "./test_recipes.ts";
import { stepSeed } from "../seeds/seed_hierarchy.ts";

const generators = createGeneratorRegistry([plant, rock, terrainDressing, decorScatter] as never);

function vertices(mesh: GeneratedMesh): number {
  return mesh.parts.reduce((sum, part) => sum + part.positions.length / 3, 0);
}

function terrain(samples: number): TerrainField {
  const heights = new Float32Array(samples * samples);
  for (let i = 0; i < heights.length; i++) heights[i] = Math.sin(i * 0.1);
  return {
    samples,
    heights,
    materials: new Uint8Array(samples * samples),
    materialNames: ["grass"],
  };
}

function critical(samples: number): Record<string, CriticalOutputData> {
  return { ground: { kind: "terrain", data: terrain(samples) } };
}

for (
  const [name, params] of [["plant", {}], ["plant", { canopyShape: "cone" }], ["rock", {}]] as const
) {
  Deno.test(`${name} ${JSON.stringify(params)}: each lod level has fewer vertices; lod 0 is unchanged`, () => {
    const run = (input?: { lod?: 0 | 1 | 2 }) =>
      generators.run<GeneratedMesh>(name, 7, params, input as never);
    const plain = run();
    const lod0 = run({ lod: 0 });
    assertEquals(hashGeneratedMesh(lod0), hashGeneratedMesh(plain));
    const lod1 = run({ lod: 1 });
    const lod2 = run({ lod: 2 });
    assert(vertices(lod1) < vertices(lod0), `${vertices(lod1)} < ${vertices(lod0)}`);
    assert(vertices(lod2) <= vertices(lod1), `${vertices(lod2)} <= ${vertices(lod1)}`);
    assertEquals(hashGeneratedMesh(run({ lod: 1 })), hashGeneratedMesh(lod1), "deterministic");
  });
}

Deno.test("terrainDressing: lod 2 keeps every 4th sample of 65, every sample of a 17-sample summary", () => {
  assertEquals(dressingStep(65, 1, 0), 1);
  assertEquals(dressingStep(65, 1, 1), 2);
  assertEquals(dressingStep(65, 1, 2), 4);
  assertEquals(dressingStep(17, 1, 2), 1);
  assertEquals(dressingStep(65, 3, 1), 3, "a coarser step param wins");
  const dress = (samples: number, lod: 0 | 1 | 2) =>
    generators.run<GeneratedMesh>("terrainDressing", 1, {}, { critical: critical(samples), lod });
  const full = dress(65, 0);
  const low = dress(65, 2);
  const summary = dress(17, 2);
  assert(vertices(low) < vertices(full) / 8, `${vertices(low)} vs ${vertices(full)}`);
  assertEquals(
    vertices(summary),
    vertices(low),
    "a summary dresses like lod 2 of the full terrain",
  );
});

function library() {
  return createRecipeLibrary([
    singleRecipe("tree.test", "plant", { generatorVersion: 2 }),
    singleRecipe("rock.test", "rock", { generatorVersion: 2 }),
    stepRecipe("chunk.test", [
      {
        id: "ground",
        side: "cosmetic",
        generator: "terrainDressing",
        generatorVersion: 1,
        params: {},
        input: { points: null, avoid: [] },
        place: [],
      },
      {
        id: "trees",
        side: "cosmetic",
        generator: "decorScatter",
        generatorVersion: 1,
        params: { density: 0.05 },
        input: { points: null, avoid: [] },
        place: [{ recipe: "tree.test", weight: 1, variants: 2, variation: {} }],
      },
    ]),
  ]);
}

Deno.test("runRecipe: input.lod reaches placed Recipes and their mesh keys carry it", () => {
  const context = { library: library(), generators };
  const full = runRecipe(context, "chunk.test", { seed: 3, input: { critical: critical(65) } });
  const lod1 = runRecipe(context, "chunk.test", {
    seed: 3,
    input: { critical: critical(65), lod: 1 },
  });
  assert(full.meshes.some((entry) => entry.key.startsWith("chunk.test/ground#")), "dressing drawn");
  const treeKeys = (output: typeof full) =>
    output.meshes.map((entry) => entry.key).filter((key) => key.startsWith("tree.test#"));
  assert(treeKeys(full).length > 0);
  assert(treeKeys(full).every((key) => !key.includes("@lod")));
  assertEquals(treeKeys(lod1), treeKeys(full).map((key) => `${key}@lod1`));
  assertEquals(meshKeyOf("tree.test", 1, 2), "tree.test#00000001@lod2");
  assertEquals(
    full.batches.reduce((sum, batch) => sum + batch.ranks.length, 0),
    lod1.batches.reduce((sum, batch) => sum + batch.ranks.length, 0),
    "the same instances (density is render's business)",
  );
});

Deno.test('runRecipe: detail "low" runs only terrainDressing steps, with lod 2', () => {
  const context = { library: library(), generators };
  const low = runRecipe(context, "chunk.test", {
    seed: 3,
    input: { critical: critical(65), detail: "low" },
  });
  assertEquals(low.meshes.map((entry) => entry.key), [
    meshKeyOf("chunk.test/ground", stepSeed(3, "ground"), 2),
  ]);
  assertEquals(
    low.batches.map((batch) => [...batch.transforms]),
    [[0, 0, 0, 0, 1]],
    "drawn at the origin",
  );
  const dressing = low.data.ground as GeneratedMesh;
  assertEquals(low.meshes[0].mesh, dressing);
  const lod2 = generators.run<GeneratedMesh>("terrainDressing", 0, {}, {
    critical: critical(65),
    lod: 2,
  });
  assertEquals(vertices(dressing), vertices(lod2));
  assertEquals(Object.keys(low.data), ["ground"]);
  const single = runRecipe(context, "tree.test", { seed: 3, input: { detail: "low" } });
  assertEquals(single.meshes, [], "a single plant Recipe draws nothing at low detail");
});
