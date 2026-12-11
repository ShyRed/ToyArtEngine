import { assert, assertEquals, assertThrows } from "@std/assert";
import { loadDocument } from "@toyart/assets";
import { isToyArtError } from "@toyart/core";
import type { RecipeDocument, RecipeStep } from "./recipe_document.ts";
import { recipeFormat, recipeJsonSchema, validateRecipeDocument } from "./recipe_format.ts";
import { recipeNameOfFile } from "./recipe_rules.ts";
import { singleRecipe, stepRecipe } from "./test_recipes.ts";

/** A valid scatter step placing one Recipe. */
function scatterStep(fields: Partial<RecipeStep> = {}): RecipeStep {
  return {
    id: "trees",
    side: "cosmetic",
    generator: "decorScatter",
    generatorVersion: 1,
    params: {},
    input: { points: null, avoid: [] },
    place: [{ recipe: "tree.round-oak", weight: 1, variants: 4, variation: {} }],
    ...fields,
  };
}

/** The problem paths of an invalid document (TAE7904). */
function problemPaths(document: unknown, file?: string): string[] {
  const error = assertThrows(() => validateRecipeDocument(document, file));
  assert(isToyArtError(error, "TAE7904"), String(error));
  return (error.problems ?? []).map((problem) => problem.path);
}

Deno.test("valid single-Generator and step Recipes pass", () => {
  const preset = singleRecipe("tree.round-oak", "plant", { params: { height: [2.8, 4.2] } });
  assertEquals(validateRecipeDocument(preset, "presets/tree.round-oak.recipe.json"), preset);
  const village = stepRecipe("village.sample", [
    scatterStep(),
    scatterStep({
      id: "rocks",
      input: { points: null, avoid: ["trees"] },
      place: [{ recipe: "rock.boulder", weight: 2, variants: 1, variation: { scale: 0.3 } }],
    }),
    {
      ...scatterStep({
        id: "flowers",
        generator: "testEcho",
        input: { points: "trees", avoid: [] },
      }),
    },
    scatterStep({ id: "layout", side: "critical", generator: "layout", place: [] }),
  ], { seed: 7 });
  assertEquals(validateRecipeDocument(village), village);
});

Deno.test("TAE7904: name pattern, file name, doc and tags", () => {
  assertEquals(problemPaths(singleRecipe("Tree", "plant")), ["name"]);
  assertEquals(problemPaths(singleRecipe("tree", "plant")), ["name"]);
  assertEquals(problemPaths(singleRecipe("tree.Oak", "plant")), ["name"]);
  assertEquals(problemPaths(singleRecipe("tree.oak", "plant"), "tree.pine.recipe.json"), ["name"]);
  assertEquals(
    problemPaths({ ...singleRecipe("tree.oak", "plant"), doc: 3, tags: ["a", 1] }),
    ["doc", "tags"],
  );
});

Deno.test("TAE7904: exactly one of generator and steps", () => {
  assertEquals(problemPaths(stepRecipe("a.b", [])), ["generator"]);
  assertEquals(problemPaths(singleRecipe("a.b", "plant", { steps: [scatterStep()] })), ["steps"]);
  assertEquals(
    problemPaths(stepRecipe("a.b", [scatterStep()], { generatorVersion: 1 })),
    ["generatorVersion"],
  );
  assertEquals(
    problemPaths(stepRecipe("a.b", [scatterStep()], { extends: "c.d", params: { x: 1 } })),
    ["extends", "params"],
  );
});

Deno.test("TAE7904: the generator key is required, even in a step Recipe", () => {
  const { generator: _generator, ...withoutGenerator } = stepRecipe("village.sample", [
    scatterStep(),
  ]);
  assertEquals(problemPaths(withoutGenerator), ["generator"]);
});

Deno.test("TAE7904: versions, seed, extends and unknown keys", () => {
  assertEquals(problemPaths(singleRecipe("a.b", "plant", { generatorVersion: 0 })), [
    "generatorVersion",
  ]);
  assertEquals(problemPaths(singleRecipe("a.b", "plant", { generatorVersion: 1.5 })), [
    "generatorVersion",
  ]);
  assertEquals(problemPaths(singleRecipe("a.b", "Plant")), ["generator"]);
  assertEquals(problemPaths(singleRecipe("a.b", "plant", { seed: -1 })), ["seed"]);
  assertEquals(problemPaths(singleRecipe("a.b", "plant", { seed: 2 ** 32 })), ["seed"]);
  assertEquals(problemPaths(singleRecipe("a.b", "plant", { extends: "a.b" })), ["extends"]);
  assertEquals(problemPaths(singleRecipe("a.b", "plant", { extends: "nope" })), ["extends"]);
  assertEquals(problemPaths({ ...singleRecipe("a.b", "plant"), style: {} }), ["style"]);
  assertEquals(problemPaths({ ...singleRecipe("a.b", "plant"), type: "level" }), ["type"]);
});

Deno.test("TAE7904: step ids, sides, inputs and placements", () => {
  const recipe = (steps: RecipeStep[]) => stepRecipe("a.b", steps);
  assertEquals(problemPaths(recipe([scatterStep({ id: "Trees" })])), ["steps[0].id"]);
  assertEquals(problemPaths(recipe([scatterStep(), scatterStep()])), ["steps[1].id"]);
  assertEquals(problemPaths(recipe([scatterStep({ side: "server" as never })])), [
    "steps[0].side",
  ]);
  assertEquals(
    problemPaths(recipe([scatterStep({ input: { points: "later", avoid: ["trees"] } })])),
    ["steps[0].input.points", "steps[0].input.avoid[0]"],
  );
  assertEquals(problemPaths(recipe([scatterStep({ generator: "plant" })])), ["steps[0].place"]);
  assertEquals(
    problemPaths(recipe([scatterStep({
      place: [{
        recipe: "tree",
        weight: 0,
        variants: 17,
        variation: { tilt: 1, scale: -1 } as never,
      }],
    })])),
    [
      "steps[0].place[0].recipe",
      "steps[0].place[0].weight",
      "steps[0].place[0].variants",
      "steps[0].place[0].variation.tilt",
      "steps[0].place[0].variation.scale",
    ],
  );
});

Deno.test("recipeFormat loads a Project Recipe with an Asset ID through loadDocument", () => {
  const document = { ...singleRecipe("tree.tall-pine", "plant"), id: "recipe.tree-tall-pine" };
  const loaded = loadDocument<RecipeDocument>(recipeFormat, JSON.stringify(document), {
    registry: null,
    file: "recipes/tree.tall-pine.recipe.json",
  });
  assertEquals(loaded.name, "tree.tall-pine");
  const error = assertThrows(() =>
    loadDocument(recipeFormat, JSON.stringify(document), {
      registry: null,
      file: "recipes/tree.other.recipe.json",
    })
  );
  assert(isToyArtError(error, "TAE7201"));
});

Deno.test("recipeFormat declares the contract's type, suffix and asset type; the schema requires every key", () => {
  assertEquals(recipeFormat.type, "recipe");
  assertEquals(recipeFormat.formatVersion, 1);
  assertEquals(recipeFormat.fileSuffix, ".recipe.json");
  assertEquals(recipeFormat.assetType, "recipe");
  const schema = recipeJsonSchema();
  assertEquals(schema.$id, "recipe.schema.json");
  assert((schema.required as string[]).includes("steps"));
  assertEquals(recipeNameOfFile("a/b/tree.oak.recipe.json"), "tree.oak");
  assertEquals(recipeNameOfFile("tree.oak.json"), null);
});

Deno.test("TAE7904: critical step limits of the CriticalData message", () => {
  const critical = (id: string) =>
    scatterStep({ id, side: "critical", generator: "layout", place: [] });
  const longId = "boulderPlacementsAlongTheNorthEdge";
  assertEquals(problemPaths(stepRecipe("a.b", [critical(longId)])), ["steps[0].id"]);
  assertEquals(
    validateRecipeDocument(stepRecipe("a.b", [scatterStep({ id: longId })])).name,
    "a.b",
  );
  const many = Array.from({ length: 17 }, (_, index) => critical(`step${index}`));
  assertEquals(problemPaths(stepRecipe("a.b", many)), ["steps"]);
  assertEquals(validateRecipeDocument(stepRecipe("a.b", many.slice(0, 16))).name, "a.b");
});

Deno.test("impostorVariants: an integer 1..16 next to impostor: true passes (M23 §4.6)", () => {
  for (const impostorVariants of [1, 6, 16]) {
    const recipe = singleRecipe("tree.oak", "plant", { impostor: true, impostorVariants });
    assertEquals(validateRecipeDocument(recipe), recipe);
  }
  const schema = recipeJsonSchema() as { properties: Record<string, Record<string, unknown>> };
  assertEquals(schema.properties.impostorVariants.minimum, 1);
  assertEquals(schema.properties.impostorVariants.maximum, 16);
});

Deno.test("TAE7966: impostorVariants out of range or without impostor: true", () => {
  const invalid = [
    { impostor: true, impostorVariants: 0 },
    { impostor: true, impostorVariants: 17 },
    { impostor: true, impostorVariants: 2.5 },
    { impostorVariants: 4 },
    { impostor: false, impostorVariants: 4 },
  ];
  for (const fields of invalid) {
    const error = assertThrows(() =>
      validateRecipeDocument(singleRecipe("tree.oak", "plant", fields))
    );
    assert(isToyArtError(error, "TAE7966"), `${JSON.stringify(fields)}: ${error}`);
    assertEquals((error.problems ?? []).map((problem) => problem.path), ["impostorVariants"]);
  }
});

Deno.test("TAE7904 lists an invalid impostorVariants with the Recipe's other problems", () => {
  const recipe = { ...singleRecipe("tree.oak", "plant", { impostorVariants: 99 }), doc: 3 };
  assertEquals(problemPaths(recipe), ["doc", "impostorVariants"]);
});
