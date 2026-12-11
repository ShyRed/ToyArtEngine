/**
 * Impostor owners (REN-39; M21 §13, M23 §4.3): the generated drawables hand every placement of an
 * Impostor owner to the Owner Batches (never a Static Batch or a draw of its own), and the owner
 * list reads whether an owner draws from them, without walking the scene.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { generatedBench } from "../generated/generated_test_kit.ts";
import { ImpostorOwners } from "./impostor_owners.ts";

Deno.test("a generated Impostor tree draws in the Owner Batches, and its owner sees it drawn", async () => {
  const bench = generatedBench();
  const world = bench.sim.world;
  const batches = bench.content.drawables.owners;
  const owners = new ImpostorOwners(world, (entity) => batches.has(entity));
  owners.start();
  const tree = world.spawn({ transform: {}, recipe: { recipe: "tree.layered-oak", seed: 1 } });
  const bush = world.spawn({
    transform: { position: { x: 6, y: 0, z: 0 } },
    recipe: { recipe: "bush.clump", seed: 2 },
  });
  world.flush();
  assertEquals(owners.list.map((owner) => owner.species), ["tree.layered-oak#1", "bush.clump#2"]);
  assertEquals(owners.list.map((owner) => owner.drawn), [false, false], "nothing applied yet");
  await bench.settle();
  assertEquals(owners.list.map((owner) => owner.drawn), [true, true]);
  assertEquals(bench.content.drawables.statics.draws, 0, "no Impostor is merged into a batch");
  assert(!bench.content.drawables.instanced.has(tree.id), "no per-owner draws");
  assert(!bench.content.drawables.instanced.has(bush.id));
  assert(batches.has(tree.id) && batches.has(bush.id));
  owners.dispose();
  bench.content.dispose();
});

Deno.test("refreshSpecies follows a changed Recipe seed", async () => {
  const bench = generatedBench();
  const world = bench.sim.world;
  const owners = new ImpostorOwners(world, () => true);
  owners.start();
  const tree = world.spawn({ transform: {}, recipe: { recipe: "tree.layered-oak", seed: 1 } });
  world.flush();
  owners.refreshSpecies();
  assertEquals(owners.list[0].species, "tree.layered-oak#1");
  tree.recipe.seed = 4;
  owners.refreshSpecies();
  assertEquals(owners.list[0].species, "tree.layered-oak#4");
  assertEquals([...owners.usedSpecies(new Set())], ["tree.layered-oak#4"]);
  world.despawn(tree);
  world.flush();
  assertEquals(owners.list.length, 0);
  owners.dispose();
  await bench.settle();
  bench.content.dispose();
});

Deno.test("an Entity whose Recipe becomes an Impostor Recipe joins the list, and leaves it", async () => {
  const bench = generatedBench();
  const world = bench.sim.world;
  const owners = new ImpostorOwners(world, () => true);
  owners.start();
  const plant = world.spawn({ transform: {}, recipe: { recipe: "bush.round", seed: 1 } });
  world.flush();
  owners.refreshSpecies();
  assertEquals(owners.list.length, 0, "bush.round is no Impostor Recipe");
  plant.recipe.recipe = "bush.clump";
  owners.refreshSpecies();
  assertEquals(owners.list.map((owner) => owner.species), ["bush.clump#1"]);
  plant.recipe.recipe = "bush.round";
  owners.refreshSpecies();
  assertEquals(owners.list.length, 0, "back to a plain Recipe");
  // A hot reload that sets `impostor` on the Recipe itself.
  const recipes = world.resource("recipes");
  recipes.register(
    { ...recipes.get("bush.round"), impostor: true },
    recipes.originOf("bush.round"),
  );
  owners.refreshSpecies();
  assertEquals(owners.list.map((owner) => owner.species), ["bush.round#1"]);
  world.despawn(plant);
  world.flush();
  assertEquals(owners.list.length, 0);
  owners.dispose();
  await bench.settle();
  bench.content.dispose();
});

Deno.test("after a seed change an owner is not drawn until its new species' content lands", async () => {
  const bench = generatedBench();
  const world = bench.sim.world;
  const batches = bench.content.drawables.owners;
  const owners = new ImpostorOwners(
    world,
    (entity, species) => batches.drawsSpecies(entity, species),
  );
  owners.start();
  const tree = world.spawn({ transform: {}, recipe: { recipe: "tree.layered-oak", seed: 1 } });
  await bench.settle();
  assertEquals(owners.list[0].drawn, true);
  tree.recipe.seed = 4;
  owners.refreshSpecies();
  assert(batches.has(tree.id), "the old species' instances stay until the new content lands");
  assertEquals(owners.list[0].drawn, false, "no meshes of tree.layered-oak#4 yet: nothing to bake");
  assertEquals(batches.speciesMeshes("tree.layered-oak#4").length, 0);
  await bench.settle();
  assertEquals(owners.list[0].drawn, true);
  assert(batches.speciesMeshes("tree.layered-oak#4").length > 0);
  owners.dispose();
  bench.content.dispose();
});
