/**
 * Recipes in the asset browser (M11 §13.2): rows by origin with tag search, Project Recipe Assets
 * resolved to their names, and a drop spawning one `recipe` Entity with a random seed (one command).
 */

import { assert, assertEquals } from "@std/assert";
import { createRecipeLibrary, type RecipeDocument } from "@toyart/procgen";
import { SHIPPED_RECIPES } from "@toyart/procgen/generators";
import { createCommandStack } from "../commands/command_stack.ts";
import { entityByUid } from "../commands/entity_values.ts";
import { headlessGame } from "../editor_test_support.ts";
import { EDITOR_CONTENT_TOOLS } from "../save/content_tools.ts";
import {
  dropRecipeCommand,
  randomRecipeSeed,
  recipeEntry,
  recipeNameOfAsset,
  recipeRows,
} from "./recipe_drop.ts";
import { droppedRecipeName } from "./recipe_list.tsx";

/** A Project Recipe extending a shipped Generator Preset, with its envelope id. */
const TALL_PINE = {
  ...SHIPPED_RECIPES.find((recipe) => recipe.name === "tree.cone-fir")!,
  id: "recipe.tree-tall-pine",
  name: "tree.tall-pine",
  doc: "A taller fir.",
  tags: ["tree", "tall"],
  extends: "tree.cone-fir",
  params: {},
} as RecipeDocument;

function library() {
  const recipes = createRecipeLibrary(SHIPPED_RECIPES);
  recipes.register(TALL_PINE, "project");
  return recipes;
}

Deno.test("recipeRows splits Project and Engine Recipes and searches names and tags", () => {
  const rows = recipeRows(library(), "");
  assertEquals(rows.project.map((row) => row.name), ["tree.tall-pine"]);
  assertEquals(rows.engine.length, SHIPPED_RECIPES.length);
  const tall = recipeRows(library(), "TALL");
  assertEquals([tall.project.length, tall.engine.length], [1, 0]);
  const kits = recipeRows(library(), "kit");
  assert(kits.engine.every((row) => row.name.startsWith("kit.") || row.tags.includes("kit")));
  assert(kits.engine.some((row) => row.name === "kit.stone-path"));
});

Deno.test("recipeNameOfAsset finds a Project Recipe by its Asset ID", () => {
  assertEquals(recipeNameOfAsset(library(), "recipe.tree-tall-pine"), "tree.tall-pine");
  assertEquals(recipeNameOfAsset(library(), "recipe.missing"), null);
});

Deno.test("recipeEntry places a recipe Component with a 64 m area at the snapped point", () => {
  assertEquals(recipeEntry("oak-1", "tree.round-oak", { x: 1.1, y: 0, z: -2.38 }, 7), {
    id: "oak-1",
    transform: { position: { x: 1, y: 0, z: -2.5 } },
    recipe: { recipe: "tree.round-oak", seed: 7, overrides: {}, size: { x: 64, y: 64 } },
  } as never);
  const seed = randomRecipeSeed();
  assert(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff);
});

Deno.test("a drop spawns one recipe Entity in one command; undo removes it", async () => {
  const game = await headlessGame();
  try {
    const world = game.world;
    assertEquals(
      droppedRecipeName(world, { id: "x", type: "recipe", recipe: "tree.round-oak" }),
      "tree.round-oak",
    );
    assertEquals(droppedRecipeName(world, { id: "recipe.unknown", type: "recipe" }), null);
    const stack = createCommandStack(world);
    const dropped = dropRecipeCommand({
      world,
      recipe: "tree.round-oak",
      point: { x: 2, y: 0, z: 3 },
      tools: EDITOR_CONTENT_TOOLS,
      seed: 99,
    });
    stack.run(dropped.command);
    world.flush();
    assertEquals(dropped.uid, "tree-round-oak-1");
    const entity = entityByUid(world, dropped.uid);
    assertEquals(entity?.recipe, {
      recipe: "tree.round-oak",
      seed: 99,
      overrides: {},
      size: { x: 64, y: 64 },
      avoid: "auto",
    });
    assertEquals(entity?.transform?.position, { x: 2, y: 0, z: 3 });
    assertEquals(stack.history(), ["Place tree.round-oak"]);
    stack.undo();
    assertEquals(entityByUid(world, dropped.uid), undefined);
  } finally {
    game.stop();
  }
});
