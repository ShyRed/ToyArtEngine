/**
 * The Generation section's edits (M12 §14): each change is one undoable `setLevelSettingsCommand`
 * on the working Level settings; the Problems panel reports TAE7918 and TAE7919.
 */

import { assert, assertEquals } from "@std/assert";
import type { RecipeLibrary } from "@toyart/procgen";
import type { LevelSettings } from "@toyart/world";
import { createCommandStack } from "../commands/command_stack.ts";
import { setLevelSettingsCommand } from "../commands/document_commands.ts";
import { headlessGame } from "../editor_test_support.ts";
import { collectProblems } from "../problems/problems.ts";
import { resetWorkingDocument, workingDocument } from "../session/working_document.ts";
import {
  generationCommand,
  rowNumber,
  selectRecipe,
  withRerolledSeed,
  withSeed,
} from "./generation_edits.ts";
import { type LevelRecipeSetting, recipeSettingOf, withOverride } from "./level_recipe_setting.ts";
import { levelRecipeProblems } from "./level_recipe_problems.ts";
import { YARD_RECIPE } from "./testdata/generation_fixtures.ts";

const factories = { setLevelSettingsCommand };

Deno.test("Recipe, seed and override edits compute the next setting", () => {
  const first = selectRecipe(null, "yard.test", () => 0.5)!;
  assertEquals(first, { name: "yard.test", seed: 2147483648, overrides: {} });
  const tuned = withOverride(first, "ground.amplitude", 9);
  assertEquals(selectRecipe(tuned, "yard.test"), tuned); // same Recipe: unchanged
  assertEquals(selectRecipe(tuned, "village.sample"), {
    name: "village.sample",
    seed: 2147483648,
    overrides: {},
  });
  assertEquals(selectRecipe(tuned, ""), null);
  assertEquals(withSeed(first, 42)?.seed, 42);
  assertEquals(withSeed(first, -1), null);
  assertEquals(withSeed(first, 1.5), null);
  assertEquals(withSeed(first, 2 ** 32), null);
  assertEquals(withRerolledSeed(first, () => 0).seed, 0);
  assertEquals(withRerolledSeed(first, () => 0.9999999999).seed, 4294967295);
  assertEquals(withOverride(tuned, "ground.amplitude", undefined).overrides, {});
  assertEquals(rowNumber({ min: 0, max: 20 }, "25"), 20);
  assertEquals(rowNumber({ integer: true }, "2.6"), 3);
  assertEquals(rowNumber({}, "x"), null);
});

Deno.test("every Generation change is one undoable setLevelSettingsCommand", async () => {
  const game = await headlessGame();
  try {
    const world = game.world;
    resetWorkingDocument(world, {
      type: "level",
      formatVersion: 5,
      id: "level.yard",
      name: "yard",
      componentVersions: {},
      entities: [],
      settings: { killPlaneY: -10 },
    });
    const stack = createCommandStack(world);
    const current = () => recipeSettingOf(workingDocument(world).settings);
    const first: LevelRecipeSetting = { name: "yard.test", seed: 7, overrides: {} };
    stack.run(generationCommand(factories, first));
    assertEquals(current(), first);
    const tuned = withOverride(first, "ground.amplitude", 9);
    stack.run(generationCommand(factories, tuned));
    assertEquals(current(), tuned);
    assertEquals(stack.history().length, 2);
    stack.undo();
    assertEquals(current(), first);
    stack.run(generationCommand(factories, null)); // None removes settings.recipe
    assertEquals("recipe" in workingDocument(world).settings, false);
    assertEquals(workingDocument(world).settings.killPlaneY, -10);
    stack.undo();
    assertEquals(current(), first);
    stack.undo();
    assertEquals(current(), null);
  } finally {
    await game.stop();
  }
});

Deno.test("the Problems panel lists TAE7918 and TAE7919 for the Level's Recipe", async () => {
  const game = await headlessGame();
  try {
    const world = game.world;
    const library = world.resource("recipes") as RecipeLibrary;
    library.register(YARD_RECIPE, "project");
    const settings = (recipe: LevelRecipeSetting) => ({ recipe }) as unknown as LevelSettings;
    const unknown = levelRecipeProblems(
      world,
      settings({ name: "yard.tset", seed: 1, overrides: {} }),
    );
    assertEquals(unknown.map((problem) => [problem.code, problem.severity]), [[
      "TAE7918",
      "error",
    ]]);
    assert(unknown[0].message.includes("yard.test")); // did you mean
    const keys = levelRecipeProblems(
      world,
      settings({
        name: "yard.test",
        seed: 1,
        overrides: {
          "ground.anything": 1, // critical params are checked by the server
          "grass.density": 0.5,
          "grass.nope": 1,
          "water.level": 2,
        },
      }),
    );
    assertEquals(keys.map((problem) => problem.code), ["TAE7919", "TAE7919"]);
    assert(keys[0].message.includes(`"grass.nope"`));
    assert(keys[1].message.includes(`no step "water"`));
    const all = collectProblems(
      world,
      game.registry,
      game.assets,
      settings({ name: "missing.recipe", seed: 1, overrides: {} }),
    );
    assert(all.some((problem) => problem.code === "TAE7918"));
    assertEquals(levelRecipeProblems(world, {}), []);
  } finally {
    await game.stop();
  }
});
