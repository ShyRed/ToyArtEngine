import { assert, assertEquals, assertNotEquals, assertThrows } from "@std/assert";
import { isToyArtError, SeededRandom } from "@toyart/core";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { objectSeed, stepSeed, variantSeed } from "../seeds/seed_hierarchy.ts";
import { instanceVariation } from "../variation/variation.ts";
import type { RecipeStep } from "./recipe_document.ts";
import { createRecipeLibrary } from "./recipe_library.ts";
import { meshKeyOf } from "./recipe_output.ts";
import { overridesOf } from "./recipe_overrides.ts";
import { runRecipe } from "./run_recipe.ts";
import { RECIPE_TEST_GENERATORS, singleRecipe, stepRecipe } from "./test_recipes.ts";

const generators = createGeneratorRegistry(RECIPE_TEST_GENERATORS);

function scatter(fields: Partial<RecipeStep> = {}): RecipeStep {
  return {
    id: "trees",
    side: "cosmetic",
    generator: "decorScatter",
    generatorVersion: 1,
    params: { count: 4 },
    input: { points: null, avoid: [] },
    place: [
      { recipe: "block.tall", weight: 3, variants: 2, variation: {} },
      { recipe: "block.wide", weight: 1, variants: 1, variation: { yawDegrees: 0, scale: 0 } },
    ],
    ...fields,
  };
}

function library() {
  return createRecipeLibrary([
    singleRecipe("block.tall", "testBlock", { params: { height: [3, 5] } }),
    singleRecipe("block.wide", "testBlock", { params: { size: 4 } }),
    singleRecipe("echo.data", "testEcho", { generatorVersion: 2 }),
    stepRecipe("village.test", [
      scatter(),
      scatter({
        id: "rocks",
        params: { count: 6 },
        input: { points: null, avoid: ["trees"] },
        place: [{ recipe: "block.wide", weight: 1, variants: 3, variation: {} }],
      }),
      scatter({ id: "notes", generator: "testEcho", generatorVersion: 2, params: {}, place: [] }),
    ]),
  ]);
}

const context = { library: library(), generators };

Deno.test("a single-Generator mesh Recipe gives one mesh and one instance at the origin", () => {
  const output = runRecipe(context, "block.tall", { seed: 9 });
  const key = meshKeyOf("block.tall", 9);
  assertEquals(output.meshes.map((entry) => entry.key), [key]);
  assertEquals(output.batches.length, 1);
  assertEquals([...output.batches[0].transforms], [0, 0, 0, 0, 1]);
  assertEquals([...output.batches[0].ranks], [0]);
  assertEquals(output.data, {});
  assertEquals(key, "block.tall#00000009");
});

Deno.test("a single-Generator data Recipe places nothing and returns its output in data", () => {
  const output = runRecipe(context, "echo.data", { seed: 4, overrides: { label: "hi" } });
  assertEquals(output.meshes, []);
  assertEquals((output.data["echo.data"] as { params: { label: string } }).params.label, "hi");
});

Deno.test("a step Recipe places by weight and variant seed and pools variants", () => {
  const output = runRecipe(context, "village.test", { seed: 21 });
  const seedOfStep = stepSeed(21, "trees");
  const keys = output.meshes.map((entry) => entry.key);
  assertEquals(keys, [...keys].sort());
  assertEquals(output.batches.map((batch) => batch.meshKey), [...keys].sort());
  // The 16 tree points use at most 2 + 1 meshes.
  const treeKeys = keys.filter((key) =>
    key === meshKeyOf("block.tall", variantSeed(seedOfStep, "block.tall", 0)) ||
    key === meshKeyOf("block.tall", variantSeed(seedOfStep, "block.tall", 1)) ||
    key === meshKeyOf("block.wide", variantSeed(seedOfStep, "block.wide", 0))
  );
  assert(treeKeys.length >= 2 && treeKeys.length <= 3, String(treeKeys));
  // Point 0's pick and variation follow objectSeed(stepSeed, 0).
  const random = new SeededRandom(objectSeed(seedOfStep, 0));
  const placement = random.weightedIndex([3, 1]) === 0 ? "block.tall" : "block.wide";
  const variant = random.int(0, placement === "block.tall" ? 1 : 0);
  const key = meshKeyOf(placement, variantSeed(seedOfStep, placement, variant));
  const batch = output.batches.find((entry) => entry.meshKey === key)!;
  const variation = instanceVariation(
    objectSeed(seedOfStep, 0),
    placement === "block.tall" ? {} : { yawDegrees: 0, scale: 0 },
  );
  const yaws = [];
  for (let i = 0; i < batch.ranks.length; i++) yaws.push(batch.transforms[i * 5 + 3]);
  assert(yaws.includes(Math.fround(variation.yaw)), "point 0's yaw is in its batch");
  assertEquals(output.data.notes !== undefined, true);
});

Deno.test("ranks are sorted ascending in every batch; output is deterministic", () => {
  const a = runRecipe(context, "village.test", { seed: 5 });
  for (const batch of a.batches) {
    for (let i = 1; i < batch.ranks.length; i++) assert(batch.ranks[i - 1] <= batch.ranks[i]);
    assertEquals(batch.transforms.length, batch.ranks.length * 5);
    assertEquals(batch.tints.length, batch.ranks.length * 2);
  }
  const b = runRecipe(context, "village.test", { seed: 5 });
  assertEquals(a, b);
  assertNotEquals(a, runRecipe(context, "village.test", { seed: 6 }));
});

Deno.test("input.avoid adds the footprints of earlier steps' placed instances", () => {
  const output = runRecipe(context, "village.test", { seed: 21, input: { size: { x: 8, y: 8 } } });
  const total = output.batches.reduce((sum, batch) => sum + batch.ranks.length, 0);
  // 16 trees on a 4 × 4 grid 2 m apart cover the area, so fewer than 36 rocks survive.
  assert(total < 16 + 36, String(total));
  const rockless = runRecipe(context, "village.test", {
    seed: 21,
    input: {
      size: { x: 8, y: 8 },
      avoid: [{ kind: "circle", center: { x: 0, y: 0 }, radius: 100 }],
    },
  });
  assertEquals(rockless.batches, []);
});

Deno.test("override keys: step params, placed Recipes", () => {
  const base = runRecipe(context, "village.test", { seed: 3 });
  const fewer = runRecipe(context, "village.test", { seed: 3, overrides: { "trees.count": 1 } });
  const count = (output: typeof base) =>
    output.batches.reduce((sum, batch) => sum + batch.ranks.length, 0);
  assert(count(fewer) < count(base));
  const slotted = runRecipe(context, "village.test", {
    seed: 3,
    overrides: { "block.wide.slot": "cream" },
  });
  const wide = slotted.meshes.find((entry) => entry.key.startsWith("block.wide#"))!;
  assertEquals(wide.mesh.parts[0].slots, ["cream"]);
  const plain = runRecipe(context, "block.wide", { overrides: { slot: "moss" } });
  assertEquals(plain.meshes[0].mesh.parts[0].slots, ["moss"]);
});

Deno.test("TAE7909 for a critical step without supplied output; supplied output is used", () => {
  const critical = createRecipeLibrary([
    singleRecipe("block.tall", "testBlock"),
    stepRecipe("village.critical", [
      scatter({ id: "layout", side: "critical", generator: "layout", place: [] }),
      scatter({
        id: "trees",
        generator: "testEcho",
        generatorVersion: 2,
        params: {},
        input: { points: "layout", avoid: [] },
        place: [{ recipe: "block.tall", weight: 1, variants: 1, variation: {} }],
      }),
    ]),
  ]);
  const ctx = { library: critical, generators };
  const error = assertThrows(() => runRecipe(ctx, "village.critical", {}));
  assert(isToyArtError(error, "TAE7909"));
  const layout = { positions: new Float32Array([1, 2, 3, 4]), ranks: new Float32Array([0.5, 0.1]) };
  // A supplied output passes through as is (here plain points, not a decoded Critical Data kind).
  const output = runRecipe(ctx, "village.critical", { input: { critical: { layout } as never } });
  assertEquals(output.batches.length, 1);
  assertEquals([...output.batches[0].ranks], [Math.fround(0.1), 0.5]);
  assertEquals(output.batches[0].transforms[0], 3);
});

Deno.test("TAE7907 for a step written for another Generator Version", () => {
  const old = createRecipeLibrary([
    stepRecipe("village.old", [scatter({ generatorVersion: 3, place: [] })]),
  ]);
  const error = assertThrows(() => runRecipe({ library: old, generators }, "village.old", {}));
  assert(isToyArtError(error, "TAE7907"));
});

Deno.test("overridesOf turns the Component's typed overrides into plain values", () => {
  assertEquals(
    overridesOf({
      overrides: {
        "trees.count": { kind: "number", value: 3 },
        "block.wide.slot": { kind: "string", value: "cream" },
        flat: { kind: "boolean", value: true },
      },
    }),
    { "trees.count": 3, "block.wide.slot": "cream", flat: true },
  );
});
