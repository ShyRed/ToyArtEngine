/**
 * Per-Chunk generation benches (M13 §8.6, PERF-10; `deno task bench`, report only): the cosmetic
 * half of the sandbox's `openworld.sample` Recipe for one 64 m Chunk with a synthetic critical
 * input (65 × 65 rolling terrain, 2 cottages, a tower, 10 trees, 6 rocks), plus its two heaviest
 * parts on their own: `terrainDressing@1` on the 65 × 65 field and the `house.cottage` grammar
 * building. The PERF-10 target is ≤ 8 ms per Chunk on the reference hardware; these run warm (the
 * JIT and module warm-up of each Generator's first job are excluded, like `warmMaxMs`).
 *
 * @module
 */

import type { CriticalOutputData, GameplayObject, TerrainField } from "@toyart/core";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { createRecipeLibrary } from "../recipes/recipe_library.ts";
import type { RecipeDocument } from "../recipes/recipe_document.ts";
import { runRecipe } from "../recipes/run_recipe.ts";
import { SHIPPED_RECIPES } from "../recipes/shipped_presets.ts";
import { SHIPPED_GENERATORS } from "../shipped_generators.ts";

const SAMPLES = 65;

/** Rolling hills like `terrain@1` with the sample's params (grass above 0.8 m, sand below). */
function hills(): TerrainField {
  const heights = new Float32Array(SAMPLES * SAMPLES);
  const materials = new Uint8Array(SAMPLES * SAMPLES);
  for (let z = 0; z < SAMPLES; z++) {
    for (let x = 0; x < SAMPLES; x++) {
      const h = 3 + 4 * Math.sin(x * 0.09) * Math.cos(z * 0.07) + Math.sin((x + z) * 0.3) * 0.4;
      heights[z * SAMPLES + x] = h;
      materials[z * SAMPLES + x] = h < 0.8 ? 1 : 0;
    }
  }
  return { samples: SAMPLES, heights, materials, materialNames: ["grass", "sand"] };
}

function placements(): CriticalOutputData {
  const objects: GameplayObject[] = [];
  const add = (type: string, recipe: string, x: number, z: number) =>
    objects.push({
      id: objects.length,
      type,
      recipe,
      position: { x, y: 3, z },
      yaw: objects.length * 0.7,
      variantSeed: objects.length * 7919,
      proxy: { kind: "sphere", radius: 0.5 } as const,
      loot: "",
    });
  add("house", "house.cottage", 14, 16);
  add("house", "house.cottage", 44, 40);
  add("tower", "house.tower", 30, 52);
  for (let i = 0; i < 10; i++) {
    add("tree", i % 2 === 0 ? "tree.round-oak" : "tree.cone-fir", 5 + i * 5.5, 8 + (i % 3) * 18);
  }
  for (let i = 0; i < 6; i++) add("rock", "rock.boulder", 8 + i * 9, 30 + (i % 2) * 6);
  return { kind: "placements", data: { objects } };
}

const recipe = JSON.parse(
  await Deno.readTextFile(
    new URL(
      "../../../../apps/sandbox/content/recipes/openworld.sample.recipe.json",
      import.meta.url,
    ),
  ),
) as RecipeDocument;
const context = {
  library: createRecipeLibrary([...SHIPPED_RECIPES, recipe]),
  generators: createGeneratorRegistry(SHIPPED_GENERATORS),
};
const terrain = hills();
const critical: Record<string, CriticalOutputData> = {
  terrain: { kind: "terrain", data: terrain },
  objects: placements(),
};
const input = { size: { x: 64, y: 64 }, avoid: [], critical };

// Warm-up: every Generator's first job (JIT, lazily built tables) is not measured.
runRecipe(context, "openworld.sample", { seed: 7, input });
runRecipe(context, "house.cottage", { seed: 3 });

Deno.bench("openworld.sample: one Chunk's cosmetic generation (warm)", () => {
  runRecipe(context, "openworld.sample", { seed: 7, input });
});

Deno.bench("terrainDressing@1 on a 65 x 65 terrain (warm)", () => {
  context.generators.run("terrainDressing", 7, {}, {
    critical: { ground: { kind: "terrain", data: terrain } },
  });
});

Deno.bench("house.cottage grammar building (warm)", () => {
  runRecipe(context, "house.cottage", { seed: 3 });
});
