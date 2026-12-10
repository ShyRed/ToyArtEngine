/**
 * Impostor owners find the meshes their generated content draws (REN-39; M21 §13): a single-mesh
 * Impostor Recipe (a tree, a bush) would join its Chunk's Static Batch, where no mesh belongs to
 * the Entity, so the generated drawables keep Impostor owners on per-owner instanced draws.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { generatedBench } from "../generated/generated_test_kit.ts";
import { ImpostorOwners } from "./impostor_owners.ts";

Deno.test("a generated Impostor tree draws meshes of its own that its owner finds", async () => {
  const bench = generatedBench();
  const world = bench.sim.world;
  const owners = new ImpostorOwners(world);
  owners.start();
  const tree = world.spawn({ transform: {}, recipe: { recipe: "tree.layered-oak", seed: 1 } });
  const bush = world.spawn({
    transform: { position: { x: 6, y: 0, z: 0 } },
    recipe: { recipe: "bush.clump", seed: 2 },
  });
  await bench.settle();
  owners.findMeshes(bench.scene);
  assertEquals(owners.list.map((owner) => owner.species), ["tree.layered-oak#1", "bush.clump#2"]);
  for (const owner of owners.list) {
    assert(owner.meshes.length > 0, `${owner.species} has no mesh of its own`);
  }
  assertEquals(bench.content.drawables.statics.draws, 0, "no Impostor is merged into a batch");
  assert(bench.content.drawables.instanced.has(tree.id));
  assert(bench.content.drawables.instanced.has(bush.id));
  owners.dispose();
  bench.content.dispose();
});

Deno.test("an owner without meshes walks the scene only after the scene gained objects", async () => {
  const bench = generatedBench();
  const world = bench.sim.world;
  const owners = new ImpostorOwners(world);
  owners.start();
  world.spawn({ transform: {}, recipe: { recipe: "tree.layered-oak", seed: 1 } });
  world.flush();
  for (let i = 0; i < 5; i++) owners.findMeshes(bench.scene);
  assertEquals(owners.scans, 1, "nothing was added: one walk, however many calls");
  assertEquals(owners.list[0].meshes.length, 0);
  await bench.settle(); // the generated draws join the scene
  owners.findMeshes(bench.scene);
  assertEquals(owners.scans, 2);
  assert(owners.list[0].meshes.length > 0);
  for (let i = 0; i < 5; i++) owners.findMeshes(bench.scene);
  assertEquals(owners.scans, 2, "every owner has its meshes: no walk");
  owners.dispose();
  bench.content.dispose();
});

Deno.test("scanDue: true while an owner lacks meshes and the scene gained objects since the walk", async () => {
  const bench = generatedBench();
  const world = bench.sim.world;
  const owners = new ImpostorOwners(world);
  owners.start();
  assertEquals(owners.scanDue, false, "no owner");
  world.spawn({ transform: {}, recipe: { recipe: "tree.layered-oak", seed: 1 } });
  world.flush();
  assertEquals(owners.scanDue, true, "a new owner may already have meshes in the scene");
  owners.findMeshes(bench.scene);
  assertEquals(owners.scanDue, false, "walked: nothing new to find");
  await bench.settle(); // the generated draws join the scene
  assertEquals(owners.scanDue, true);
  owners.findMeshes(bench.scene);
  assertEquals(owners.scanDue, false, "the owner has its meshes");
  owners.dispose();
  bench.content.dispose();
});
