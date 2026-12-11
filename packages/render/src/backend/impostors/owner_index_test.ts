/**
 * The Owner Index (PERF-15; M23 §4.3): the pure index, and through the Owner Batches an owner that
 * moves inside its cell, moves to another cell, despawns (the swapped instance keeps its owner's
 * state), changes species, becomes `hidden`, and two owners of one species in one cell sharing one
 * batch. Headless: the generated-content bench with the real three.js objects.
 *
 * @module
 */

import { assert, assertEquals, assertNotEquals } from "@std/assert";
import type { EntityId } from "@toyart/core";
import { generatedBench } from "../generated/generated_test_kit.ts";
import { OWNER_STATE_ATTRIBUTE, OWNER_STATE_FLOATS } from "../generated/generated_attributes.ts";
import type { Any } from "../grass/grass_material.ts";
import { IMPOSTOR_BATCH_CELL_M } from "./impostor_batches.ts";
import { OwnerIndex } from "./owner_index.ts";

const ORIGIN = { x: 0, y: 0, z: 0 };

/** The Owner Batch meshes in the scene that draw something. */
function ownerMeshes(scene: Any): Any[] {
  return scene.children.filter((child: Any) =>
    String(child.name).startsWith("generated:owners:") && child.count > 0
  );
}

/** The (fade, hidden) of every instance of `owner` in the scene's Owner Batches (at least one). */
function statesOf(scene: Any, owner: EntityId): [number, number][] {
  const states: [number, number][] = [];
  for (const mesh of ownerMeshes(scene)) {
    const array = mesh.geometry.getAttribute(OWNER_STATE_ATTRIBUTE).array as Float32Array;
    for (let i = 0; i < mesh.count; i++) {
      if (mesh.userData.toyartOwnerBatch.owners[i] === owner) {
        states.push([array[i * OWNER_STATE_FLOATS], array[i * OWNER_STATE_FLOATS + 1]]);
      }
    }
  }
  assert(states.length > 0, `owner ${owner} has instances`);
  return states;
}

async function trees(count: number, at = (i: number) => ({ x: i * 3, y: 0, z: 1 })) {
  const bench = generatedBench();
  const world = bench.sim.world;
  const entities = [];
  for (let i = 0; i < count; i++) {
    entities.push(world.spawn({
      transform: { position: at(i) },
      recipe: { recipe: "tree.layered-oak", seed: 1 },
    }));
  }
  await bench.settle();
  return { bench, world, entities, owners: bench.content.drawables.owners };
}

Deno.test("OwnerIndex: add, moved and remove keep each owner's slots", () => {
  const index = new OwnerIndex<string>();
  const a = 1 as EntityId, b = 2 as EntityId;
  index.add(a, "oak", 0);
  index.add(b, "oak", 1);
  index.add(a, "oak", 2);
  assertEquals(index.size, 2);
  assertEquals(index.slotsOf(a).map((slot) => slot.index), [0, 2]);
  assertEquals(index.moved(b, "oak", 1, 0), true);
  assertEquals(index.slotsOf(b)[0].index, 0);
  assertEquals(index.moved(b, "fern", 0, 3), false, "no slot in another batch");
  assertEquals(index.remove(a).length, 2);
  assertEquals(index.has(a), false);
  assertEquals(index.slotsOf(a).length, 0);
});

Deno.test("Owner Batches: two owners of one species in one cell draw in one batch per part", async () => {
  const { bench, entities, owners } = await trees(2);
  const meshes = ownerMeshes(bench.scene);
  assert(meshes.length > 0);
  for (const mesh of meshes) assertEquals(mesh.count, 2, mesh.name);
  const stats = { batches: 0, owners: 0, drawnOwners: 0 };
  owners.writeStats(stats);
  assertEquals(stats, { batches: meshes.length, owners: 2, drawnOwners: 2 });
  for (const entity of entities) assert(owners.has(entity.id));
  bench.content.dispose();
});

Deno.test("Owner Batches: an owner that moves inside its cell rewrites its matrices in place", async () => {
  const { bench, entities, owners } = await trees(1);
  const before = ownerMeshes(bench.scene);
  const x = before[0].instanceMatrix.array[12];
  entities[0].transform.position.x += 2;
  bench.content.sync(ORIGIN);
  const after = ownerMeshes(bench.scene);
  assertEquals(after, before, "the same batches");
  assertEquals(after[0].instanceMatrix.array[12], x + 2);
  assertEquals(after[0].userData.toyartOwnerBatch.owners[0], entities[0].id);
  assert(owners.has(entities[0].id));
  bench.content.dispose();
});

Deno.test("Owner Batches: an owner that crosses a cell moves to that cell's batches, state kept", async () => {
  const { bench, entities, owners } = await trees(1);
  const tree = entities[0].id;
  owners.setOwnerState(tree, 0.25, false);
  const before = ownerMeshes(bench.scene);
  entities[0].transform.position.x += IMPOSTOR_BATCH_CELL_M;
  bench.content.sync(ORIGIN);
  const after = ownerMeshes(bench.scene);
  assertEquals(after.length, before.length);
  for (const mesh of after) assert(!before.includes(mesh), "new cell, new batches");
  for (const mesh of before) assertEquals(mesh.count, 0, "the old cell's batches are empty");
  assertEquals(after[0].position.x, IMPOSTOR_BATCH_CELL_M, "placed at the new cell's corner");
  for (const [fade, hidden] of statesOf(bench.scene, tree)) {
    assertEquals([fade, hidden], [0.25, 0]);
  }
  bench.content.dispose();
});

Deno.test("Owner Batches: a despawn swaps the last instance into the gap with its owner's state", async () => {
  const { bench, world, entities, owners } = await trees(3);
  const [first, , last] = entities;
  owners.setOwnerState(last.id, 0.5, false);
  owners.setOwnerState(entities[1].id, 0, true);
  world.despawn(first);
  world.flush();
  await bench.settle();
  for (const mesh of ownerMeshes(bench.scene)) {
    assertEquals(mesh.count, 2);
    assertEquals(mesh.userData.toyartOwnerBatch.owners[0], last.id, "the last moved to slot 0");
    assertEquals(owners.ownerAt(mesh, 0), last.id);
    assertEquals(owners.ownerAt(mesh, 1), null, "a hidden owner is not picked");
  }
  for (const state of statesOf(bench.scene, last.id)) assertEquals(state, [0.5, 0]);
  for (const state of statesOf(bench.scene, entities[1].id)) assertEquals(state, [0, 1]);
  assertEquals(owners.has(first.id), false);
  bench.content.dispose();
});

Deno.test("Owner Batches: a species change moves the owner to the new species' batches", async () => {
  const { bench, entities, owners } = await trees(2);
  const before = ownerMeshes(bench.scene);
  entities[1].recipe.seed = 2;
  await bench.settle();
  const after = ownerMeshes(bench.scene);
  for (const mesh of before) assertEquals(mesh.count, 1, "seed 1 keeps one owner");
  const moved = after.filter((mesh: Any) => !before.includes(mesh));
  assert(moved.length > 0, "seed 2 draws in batches of its own");
  for (const mesh of moved) {
    assertEquals(mesh.userData.toyartOwnerBatch.species, "tree.layered-oak#2");
    assertEquals(owners.ownerAt(mesh, 0), entities[1].id);
  }
  bench.content.dispose();
});

Deno.test("Owner Batches: a hidden owner keeps its slots with its hidden flag set", async () => {
  const { bench, world, entities, owners } = await trees(1);
  const tree = entities[0];
  const meshes = ownerMeshes(bench.scene);
  world.add(tree, "hidden", {});
  world.flush();
  bench.content.sync(ORIGIN);
  owners.flush();
  assertEquals(ownerMeshes(bench.scene), meshes, "slots kept, nothing rebuilt");
  for (const state of statesOf(bench.scene, tree.id)) assertEquals(state, [0, 1]);
  owners.setOwnerState(tree.id, 0.2, false);
  for (const state of statesOf(bench.scene, tree.id)) {
    assertNotEquals(state[1], 0, "the Component still hides it");
  }
  world.remove(tree, "hidden");
  world.flush();
  bench.content.sync(ORIGIN);
  for (const [fade, hidden] of statesOf(bench.scene, tree.id)) {
    assertEquals(hidden, 0);
    assert(Math.abs(fade - 0.2) < 1e-6);
  }
  bench.content.dispose();
});
