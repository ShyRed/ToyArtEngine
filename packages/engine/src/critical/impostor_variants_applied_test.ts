/**
 * Impostor Variants applied to derived seeds (M23 §4.6, I5): a Critical placement of an Impostor
 * Recipe draws one of the Recipe's Impostor Variant seeds, a placement of any other Recipe keeps
 * its derived seed, and the Gameplay Object proxy collider is the same either way.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createRecipeLibrary, variantSeed } from "@toyart/procgen";
import { SHIPPED_RECIPES } from "@toyart/procgen/generators";
import { IMPOSTOR_VARIANTS_DEFAULT, impostorVariantSeed } from "@toyart/render";
import type { HeadlessGame } from "../../mod.ts";
import { criticalColliders } from "../automation_critical.ts";
import { CRITICAL_ENTITY_PREFIX } from "./critical_build.ts";
import { criticalPlacementSeed } from "./critical_placement_seed.ts";
import { criticalTestGame, testChunk, testSetting, useSetting } from "./critical_test_kit.ts";

const IMPOSTOR = "tree.layered-oak";
const PLAIN = "tree.round-oak";

/** The Impostor Variant seeds of `recipe` with `count` variants. */
function variantSeeds(recipe: string, count: number): Set<number> {
  const seeds = new Set<number>();
  for (let variant = 0; variant < count; variant++) {
    seeds.add(impostorVariantSeed(recipe, variant, count));
  }
  return seeds;
}

Deno.test("criticalPlacementSeed: an Impostor Recipe's placements share its Impostor Variants", () => {
  const recipes = createRecipeLibrary(SHIPPED_RECIPES);
  assertEquals(recipes.get(IMPOSTOR).impostor, true);
  assert(recipes.get(PLAIN).impostor !== true);
  const allowed = variantSeeds(IMPOSTOR, IMPOSTOR_VARIANTS_DEFAULT);
  const seen = new Set<number>();
  for (let dressing = 1; dressing <= 40; dressing++) {
    for (let object = 0; object < 8; object++) {
      const seed = criticalPlacementSeed(recipes, IMPOSTOR, dressing, object);
      assert(allowed.has(seed), `dressing ${dressing}, object ${object}`);
      seen.add(seed);
      assertEquals(
        criticalPlacementSeed(recipes, PLAIN, dressing, object),
        variantSeed(dressing, PLAIN, object % 4),
        "any other Recipe keeps its derived seed",
      );
    }
  }
  assert(seen.size > 1 && seen.size <= IMPOSTOR_VARIANTS_DEFAULT);
});

Deno.test("criticalPlacementSeed: the Recipe's impostorVariants overrides the default", () => {
  const oak = SHIPPED_RECIPES.find((document) => document.name === IMPOSTOR)!;
  const recipes = createRecipeLibrary([{ ...oak, impostorVariants: 2 }]);
  const allowed = variantSeeds(IMPOSTOR, 2);
  for (let dressing = 1; dressing <= 20; dressing++) {
    assert(allowed.has(criticalPlacementSeed(recipes, IMPOSTOR, dressing, 3)));
  }
});

function treeOf(game: HeadlessGame) {
  return game.world.entities.find((e) =>
    e.name?.value.startsWith(CRITICAL_ENTITY_PREFIX) && e.recipe !== undefined &&
    e.criticalInput === undefined
  )!;
}

Deno.test("a Critical tree of an Impostor Recipe draws an Impostor Variant, its collider unchanged", async () => {
  const { game, store } = await criticalTestGame();
  try {
    useSetting(game, testSetting());
    store.set(testChunk(1, { treeRecipe: PLAIN }));
    game.step(1);
    const colliders = criticalColliders(game.world);
    assertEquals(treeOf(game).recipe!.recipe, PLAIN);

    store.set(testChunk(2, { treeRecipe: IMPOSTOR }));
    game.step(1);
    const tree = treeOf(game).recipe!;
    assertEquals(tree.recipe, IMPOSTOR);
    assert(variantSeeds(IMPOSTOR, IMPOSTOR_VARIANTS_DEFAULT).has(tree.seed));
    assertEquals(criticalColliders(game.world), colliders, "the proxy collider is unchanged");
  } finally {
    game.stop();
  }
});
