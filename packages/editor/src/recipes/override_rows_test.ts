/**
 * The `recipe.overrides` inspector model (M11 §13.3): tunable params grouped per Generator, step
 * and placed Recipe with resolved values, and override writes through `setFieldCommand` that merge
 * inside a gesture and reset by removing the key.
 */

import { assert, assertEquals } from "@std/assert";
import { createGeneratorRegistry, createRecipeLibrary, type RecipeDocument } from "@toyart/procgen";
import { resolveRecipe, SHIPPED_GENERATORS, SHIPPED_RECIPES } from "@toyart/procgen/generators";
import { createCommandStack } from "../commands/command_stack.ts";
import { entityByUid } from "../commands/entity_values.ts";
import { setFieldCommand } from "../commands/field_commands.ts";
import { joinFieldPath } from "../commands/field_path.ts";
import { headlessGame } from "../editor_test_support.ts";
import { overrideGroups, overrideKindOf } from "./override_rows.ts";
import { dropRecipeCommand } from "./recipe_drop.ts";
import { EDITOR_CONTENT_TOOLS } from "../save/content_tools.ts";

const generators = createGeneratorRegistry(SHIPPED_GENERATORS);

/** A step Recipe scattering two placed Generator Presets. */
const GROVE: RecipeDocument = {
  type: "recipe",
  formatVersion: 1,
  name: "grove.test",
  doc: "Test grove.",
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
    params: { minDistance: [2, 4] },
    input: { points: null, avoid: [] },
    place: [
      { recipe: "tree.round-oak", weight: 2, variants: 2, variation: {} },
      { recipe: "rock.boulder", weight: 1, variants: 1, variation: {} },
    ],
  }],
};

const library = createRecipeLibrary([...SHIPPED_RECIPES, GROVE]);

Deno.test("override kinds: numbers, booleans and strings; other fields are not tunable", () => {
  assertEquals(overrideKindOf({ kind: "integer", default: 0 }), "number");
  assertEquals(overrideKindOf({ kind: "enum", values: ["a"], default: "a" }), "string");
  assertEquals(overrideKindOf({ kind: "boolean", default: false }), "boolean");
  assertEquals(overrideKindOf({ kind: "vec2", default: { x: 0, y: 0 } }), null);
});

Deno.test("a single-Generator Recipe lists its Generator's params with resolved values", () => {
  const resolved = resolveRecipe(library, generators, "tree.round-oak", { seed: 5 });
  const [group, ...rest] = overrideGroups(library, generators, "tree.round-oak", 5, {});
  assertEquals(rest, []);
  assertEquals(group.title, resolved.generator);
  assert(group.rows.length > 0);
  for (const row of group.rows) {
    assertEquals(row.key, row.param);
    assertEquals(row.value, resolved.params[row.param]);
    assertEquals(row.overridden, false);
  }
  const numeric = group.rows.find((row) => row.kind === "number")!;
  const [overridden] = overrideGroups(library, generators, "tree.round-oak", 5, {
    [numeric.key]: { kind: "number", value: Number(numeric.value) },
  });
  assertEquals(overridden.rows.find((row) => row.key === numeric.key)?.overridden, true);
});

Deno.test("a step Recipe lists each step and each placed Recipe with scoped keys", () => {
  const groups = overrideGroups(library, generators, "grove.test", 1, {
    "trees.density": { kind: "number", value: 0.5 },
  });
  assertEquals(groups.map((group) => group.title), [
    "Step trees",
    "tree.round-oak",
    "rock.boulder",
  ]);
  const step = groups[0].rows;
  assertEquals(
    step.find((row) => row.param === "minDistance")?.value,
    3,
    "a range shows its midpoint",
  );
  assertEquals(step.find((row) => row.param === "density"), {
    key: "trees.density",
    param: "density",
    def: generators.get("decorScatter").params.density,
    kind: "number",
    value: 0.5,
    overridden: true,
  });
  assert(groups[1].rows.every((row) => row.key === `tree.round-oak.${row.param}`));
});

Deno.test("override writes merge inside a gesture and Reset removes the key", async () => {
  const game = await headlessGame();
  try {
    const world = game.world;
    const stack = createCommandStack(world);
    const { uid, command } = dropRecipeCommand({
      world,
      recipe: "grove.test",
      point: { x: 0, y: 0, z: 0 },
      tools: EDITOR_CONTENT_TOOLS,
      seed: 1,
    });
    stack.run(command);
    world.flush();
    const path = joinFieldPath("overrides", "tree.round-oak.height");
    assertEquals(path, 'overrides["tree.round-oak.height"]');
    const drag = stack.beginGesture("Override tree.round-oak.height");
    for (const value of [2, 2.5, 3]) {
      stack.run(setFieldCommand(uid, "recipe", path, { kind: "number", value }));
    }
    drag.end();
    assertEquals(entityByUid(world, uid)?.recipe?.overrides, {
      "tree.round-oak.height": { kind: "number", value: 3 },
    });
    assertEquals(stack.history().length, 2, "the drag is one undo step");
    stack.run(setFieldCommand(uid, "recipe", path, undefined));
    assertEquals(entityByUid(world, uid)?.recipe?.overrides, {});
    stack.undo();
    stack.undo();
    assertEquals(entityByUid(world, uid)?.recipe?.overrides, {});
  } finally {
    game.stop();
  }
});
