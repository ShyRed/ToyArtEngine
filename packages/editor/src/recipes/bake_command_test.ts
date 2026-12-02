/**
 * "Bake Recipe to GLB" (M11 §13.4): a single-Generator Recipe bakes to a GLB whose Bake Metadata
 * records the Recipe, seed and overrides and regenerates identically; step Recipes and Generators
 * without a mesh are refused; offline the command shows TAE9608's message.
 */

import { assert, assertEquals } from "@std/assert";
import { createGeneratorRegistry, createRecipeLibrary, type RecipeDocument } from "@toyart/procgen";
import {
  readBakeMetadata,
  SHIPPED_GENERATORS,
  SHIPPED_RECIPES,
  verifyBake,
} from "@toyart/procgen/generators";
import { createCommandStack } from "../commands/command_stack.ts";
import { headlessGame, testHost } from "../editor_test_support.ts";
import { EDITOR_CONTENT_TOOLS } from "../save/content_tools.ts";
import { createEditorSession } from "../session/editor_session.ts";
import { sessionInternals } from "../session/editor_state.ts";
import { contentStateOf } from "../save/content_state.ts";
import { BAKE_RECIPE_COMMAND, bakeFileName, bakeRecipe } from "./bake_command.ts";
import { dropRecipeCommand } from "./recipe_drop.ts";

const generators = createGeneratorRegistry(SHIPPED_GENERATORS);

Deno.test("bakeRecipe writes a GLB that records the Recipe, seed and overrides and verifies", () => {
  const library = createRecipeLibrary(SHIPPED_RECIPES);
  const result = bakeRecipe(library, generators, "rock.boulder", 42, { size: 1.5 });
  assert(result.ok);
  assertEquals(result.bake.fileName, "rock.boulder-42.glb");
  const metadata = readBakeMetadata(result.bake.glb);
  assertEquals([metadata.recipe, metadata.seed, metadata.generator], ["rock.boulder", 42, "rock"]);
  assertEquals(metadata.params.size, 1.5);
  assertEquals(verifyBake(result.bake.glb, generators).ok, true);
});

Deno.test("step Recipes and Generators that output no mesh are refused with a hint", () => {
  const step: RecipeDocument = {
    type: "recipe",
    formatVersion: 1,
    name: "grove.bake",
    doc: "Test.",
    tags: [],
    generator: null,
    generatorVersion: null,
    extends: null,
    seed: null,
    params: {},
    steps: [{
      id: "trees",
      side: "cosmetic",
      generator: "decorScatter",
      generatorVersion: 1,
      params: {},
      input: { points: null, avoid: [] },
      place: [{ recipe: "tree.round-oak", weight: 1, variants: 1, variation: {} }],
    }],
  };
  const library = createRecipeLibrary([...SHIPPED_RECIPES, step]);
  const refused = bakeRecipe(library, generators, "grove.bake", 1);
  assert(!refused.ok && refused.message.includes("one by one"));
  const points = bakeRecipe(library, generators, "scatter.meadow", 1);
  assert(!points.ok && points.message.includes("mesh"));
  assertEquals(bakeFileName("tree.round-oak", 7), "tree.round-oak-7.glb");
});

Deno.test("offline, the command shows TAE9608's message; without a Recipe it asks for one", async () => {
  const game = await headlessGame();
  try {
    const session = createEditorSession(testHost(game));
    const context = sessionInternals(session).context;
    const toasts = contentStateOf(context).save.toasts;
    await BAKE_RECIPE_COMMAND.run(context);
    assert(toasts.value.at(-1)?.includes("Select a Recipe Entity"));

    const stack = createCommandStack(game.world);
    const { uid, command } = dropRecipeCommand({
      world: game.world,
      recipe: "rock.pebble-cluster",
      point: { x: 0, y: 0, z: 0 },
      tools: EDITOR_CONTENT_TOOLS,
      seed: 3,
    });
    stack.run(command);
    game.world.flush();
    session.selection.set([uid]);
    await BAKE_RECIPE_COMMAND.run(context);
    const message = toasts.value.at(-1) ?? "";
    assert(message.includes("TAE9608"), message);
    assert(message.includes("rock.pebble-cluster-3.glb"), message);
  } finally {
    game.stop();
  }
});
