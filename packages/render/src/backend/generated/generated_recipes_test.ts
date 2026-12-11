/**
 * Recipe content end to end without a GPU (§11.1, §11.4, §12.2, §13.3): only decor thins, fades
 * and drops its shadow (a village keeps every house at `decorDensity` 0.25), and an override change
 * draws the regenerated geometry, never the previous content's meshes.
 *
 * @module
 */

import { assert, assertEquals, assertNotStrictEquals } from "@std/assert";
import { type RecipeDocument, recipesOf } from "@toyart/procgen";
import { generatedBench } from "./generated_test_kit.ts";
import { OWNER_STATE_ATTRIBUTE, OWNER_STATE_PHASE } from "./generated_attributes.ts";

/** Houses on lots, then a meadow of grass between them (a small village). */
const HAMLET: RecipeDocument = {
  type: "recipe",
  formatVersion: 1,
  name: "hamlet.render-test",
  doc: "Test: cottages, then grass avoiding them.",
  tags: ["test"],
  generator: null,
  generatorVersion: null,
  extends: null,
  seed: null,
  params: {},
  steps: [{
    id: "lots",
    side: "cosmetic",
    generator: "decorScatter",
    generatorVersion: 1,
    params: { minDistance: 10, margin: 5 },
    input: { points: null, avoid: [] },
    place: [{ recipe: "house.cottage", weight: 1, variants: 1, variation: {} }],
  }, {
    id: "meadow",
    side: "cosmetic",
    generator: "decorScatter",
    generatorVersion: 1,
    params: { minDistance: 2, margin: 0.5 },
    input: { points: null, avoid: ["lots"] },
    place: [{ recipe: "grass.tuft", weight: 1, variants: 1, variation: {} }],
  }],
};

/** Lollipop trees on scatter points (not decor). */
const GROVE: RecipeDocument = {
  ...HAMLET,
  name: "grove.override-test",
  doc: "Test: lollipop trees.",
  steps: [{
    ...HAMLET.steps[0],
    id: "trees",
    params: { minDistance: 4, margin: 1 },
    place: [{ recipe: "tree.lollipop", weight: 1, variants: 1, variation: {} }],
  }],
};

Deno.test("recipes: at decorDensity 0.25 every house is drawn with shadows; grass thins", async () => {
  const bench = generatedBench("low");
  const world = bench.sim.world;
  recipesOf(world).register(HAMLET, "project");
  const hamlet = world.spawn({
    transform: {},
    recipe: { recipe: HAMLET.name, seed: 2026, size: { x: 48, y: 48 } },
  });
  await bench.settle();
  const meshes = bench.content.drawables.instanced.meshesOf(hamlet.id);
  const houses = meshes.filter((mesh) => mesh.name.includes("house.cottage#"));
  const grass = meshes.filter((mesh) => mesh.name.includes("grass.tuft#"));
  assert(houses.length > 0, "two or more cottages: instanced");
  assert(grass.length > 0);
  for (const house of houses) {
    const held = house.geometry.getAttribute(OWNER_STATE_ATTRIBUTE).count;
    assert(held >= 2);
    assertEquals(house.count, held, "every house is drawn");
    assertEquals(house.castShadow, true);
    const state = house.geometry.getAttribute(OWNER_STATE_ATTRIBUTE).array;
    assertEquals(state[OWNER_STATE_PHASE], -1, "houses do not fade");
  }
  for (const tuft of grass) {
    const held = tuft.geometry.getAttribute(OWNER_STATE_ATTRIBUTE).count;
    assert(tuft.count < held, `${tuft.count} of ${held} tufts at low`);
    assertEquals(tuft.castShadow, false);
  }
  bench.content.dispose();
});

Deno.test("recipes: an override change draws the regenerated meshes", async () => {
  const bench = generatedBench();
  const world = bench.sim.world;
  recipesOf(world).register(GROVE, "project");
  const grove = world.spawn({
    transform: {},
    recipe: { recipe: GROVE.name, seed: 4, size: { x: 30, y: 30 } },
  });
  await bench.settle();
  const instanced = bench.content.drawables.instanced;
  const [before] = instanced.entriesOf(grove.id);
  assert(before !== undefined && before.users > 0, "the trees are instanced");
  const positions = before.parts[0].attributes.position.array;
  grove.recipe.overrides["tree.lollipop.trunkRadius"] = { kind: "number", value: 0.3 };
  await bench.settle();
  const [after] = instanced.entriesOf(grove.id);
  assertNotStrictEquals(after.mesh, before.mesh, "the new mesh is drawn");
  assertNotStrictEquals(after.parts[0].attributes.position.array, positions);
  assertEquals(before.users, 0, "the old content's entry was released");
  bench.content.dispose();
  assertEquals(bench.content.drawables.cache.size, 0);
});
