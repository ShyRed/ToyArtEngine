/**
 * Owner Batches (PERF-15; M23 §4.2, §4.8): fading and hiding owners over a ramp changes no draw
 * count and builds no material or graph (headless: the batches drawn and the recording material
 * source stay constant); a flush uploads only the written `ownerState` range; the baker gets one
 * owner's meshes per species; picking resolves an instance to its owner Entity. The GPU half
 * (dither, hidden pixels and shadows of a real batch) is in `owner_batch_gpu_test.ts`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { generatedBench } from "../generated/generated_test_kit.ts";
import { OWNER_STATE_ATTRIBUTE, OWNER_STATE_FLOATS } from "../generated/generated_attributes.ts";
import type { Any } from "../grass/grass_material.ts";
import { Picker } from "../../picking/pick.ts";
import { three } from "../particles/renderable_test_kit.ts";
import { MAX_INSTANCE_SCALE_KEY } from "../generated/instance_data.ts";

/** Draws the scene would issue: visible Owner Batch meshes with instances. */
function ownerDraws(scene: Any): number {
  return scene.children.filter((child: Any) =>
    String(child.name).startsWith("generated:owners:") && child.visible && child.count > 0
  ).length;
}

async function grove() {
  const bench = generatedBench();
  const world = bench.sim.world;
  const entities = [];
  for (let i = 0; i < 6; i++) {
    entities.push(world.spawn({
      transform: { position: { x: i * 4, y: 0, z: 2 }, scale: { x: 1.5, y: 1.5, z: 1.5 } },
      recipe: { recipe: i < 4 ? "tree.layered-oak" : "bush.clump", seed: 1 },
    }));
  }
  await bench.settle();
  return { bench, entities, owners: bench.content.drawables.owners };
}

Deno.test("Owner Batches: a fade ramp and hiding add no draw and build no material", async () => {
  const { bench, entities, owners } = await grove();
  const draws = ownerDraws(bench.scene);
  const acquired = bench.materials.acquired.length;
  const live = bench.materials.live;
  const children = bench.scene.children.length;
  assert(draws > 0);
  for (let step = 0; step <= 10; step++) {
    for (const [i, entity] of entities.entries()) {
      const fade = Math.min(1, step / 10 + i * 0.05);
      owners.setOwnerState(entity.id, fade, fade >= 1);
    }
    owners.flush();
    bench.content.sync({ x: 0, y: 0, z: 0 });
    const now = ownerDraws(bench.scene);
    // A batch draws until its last owner is behind its card (then not at all), never more.
    assert(now <= draws, `step ${step}: no draw added`);
    if (step === 0) assertEquals(now, draws, "every owner shown: every batch draws");
    if (step === 10) assertEquals(now, 0, "every owner behind its card: no batch draws");
    assertEquals(bench.materials.acquired.length, acquired, "no material acquired");
    assertEquals(bench.materials.live, live);
    assertEquals(bench.scene.children.length, children, "no mesh built");
  }
  const stats = { batches: 0, owners: 0, drawnOwners: 0 };
  owners.writeStats(stats);
  assertEquals(stats.owners, 6);
  assertEquals(stats.drawnOwners, 0, "every owner behind its card");
  bench.content.dispose();
});

Deno.test("Owner Batches: a batch whose owners are all hidden is not drawn", async () => {
  const { bench, entities, owners } = await grove();
  owners.flush();
  const draws = ownerDraws(bench.scene);
  const bushes = entities.slice(4);
  const bushBatches = () =>
    (bench.scene.children as Any[]).filter((child: Any) =>
      String(child.name).includes("bush.clump") && child.visible && child.count > 0
    ).length;
  const bushDraws = bushBatches();
  assert(bushDraws > 0);
  owners.setOwnerState(bushes[0].id, 1, true);
  owners.flush();
  assertEquals(bushBatches(), bushDraws, "one bush still shown: its batches draw");
  owners.setOwnerState(bushes[1].id, 0.5, false);
  owners.setOwnerState(bushes[1].id, 1, true);
  owners.flush();
  assertEquals(bushBatches(), 0, "both bushes behind their cards");
  assertEquals(ownerDraws(bench.scene), draws - bushDraws, "the oak batches still draw");
  owners.setOwnerState(bushes[0].id, 0.9, false);
  owners.flush();
  assertEquals(bushBatches(), bushDraws, "a bush back in the fade band draws again");
  bench.content.dispose();
});

Deno.test("Owner Batches: flush uploads only the written ownerState range", async () => {
  const { bench, entities, owners } = await grove();
  owners.flush(); // the first full upload
  const oaks = (bench.scene.children as Any[]).filter((child: Any) =>
    String(child.name).includes("tree.layered-oak") && child.count > 0
  );
  const state = oaks[0].geometry.getAttribute(OWNER_STATE_ATTRIBUTE);
  state.updateRanges.length = 0; // as the backend leaves it after an upload
  const version = state.version;
  owners.setOwnerState(entities[2].id, 0.5, false);
  owners.flush();
  assertEquals(state.version, version + 1, "marked for upload");
  assertEquals(state.updateRanges.length, 1);
  assertEquals(state.updateRanges[0].count, OWNER_STATE_FLOATS, "one instance's floats");
  const range = state.updateRanges[0];
  owners.setOwnerState(entities[3].id, 0.5, false);
  owners.flush();
  assertEquals(state.updateRanges, [range], "the range object is reused (no allocation)");
  bench.content.dispose();
});

Deno.test("Owner Batches: the baker gets one owner's meshes per species, at the origin", async () => {
  const { bench, owners } = await grove();
  const oak = owners.speciesMeshes("tree.layered-oak#1") as Any[];
  assert(oak.length > 0);
  for (const mesh of oak) {
    assertEquals(mesh.parent, null, "not in the scene");
    assertEquals(mesh.count, 1, "one owner's instances");
    assertEquals([mesh.position.x, mesh.position.z], [0, 0], "at the render-space origin");
    assertEquals(mesh.scale.x, 1.5, "with the owner's scale");
  }
  assertEquals(owners.speciesMeshes("tree.layered-oak#1"), oak, "kept between bake steps");
  assertEquals(owners.speciesMeshes("rock.stack#9").length, 0, "no owner, no meshes");
  for (const child of bench.scene.children as Any[]) {
    if (!String(child.name).startsWith("generated:owners:")) continue;
    assert(child.userData[MAX_INSTANCE_SCALE_KEY] >= 1.5, "largest instance scale");
  }
  bench.content.dispose();
});

Deno.test("Owner Batches: a pick on a batch selects the owner Entity of the hit instance", async () => {
  const { bench, entities, owners } = await grove();
  bench.scene.updateMatrixWorld(true);
  const picker = new Picker(three);
  const pick = (x: number) =>
    picker.pick(
      bench.content.pickCandidates(),
      { x, y: 1.5, z: 30 },
      { x: 0, y: 0, z: -1 },
      100,
      () => true,
    );
  assertEquals(pick(8)?.id, entities[2].id);
  assertEquals(pick(12)?.id, entities[3].id);
  owners.setOwnerState(entities[2].id, 0, true);
  assert(pick(8)?.id !== entities[2].id, "a hidden owner is not picked");
  const only3 = picker.pick(
    bench.content.pickCandidates(),
    { x: 12, y: 1.5, z: 30 },
    { x: 0, y: 0, z: -1 },
    100,
    (candidate) => candidate.id !== entities[3].id,
  );
  assert(only3?.id !== entities[3].id, "accept sees the resolved Entity");
  bench.content.dispose();
});

/** The `ownerState` attribute of the first oak batch. */
function oakState(scene: Any): Any {
  const oak = (scene.children as Any[]).find((child: Any) =>
    String(child.name).includes("tree.layered-oak") && child.count > 0
  );
  return oak.geometry.getAttribute(OWNER_STATE_ATTRIBUTE);
}

Deno.test("Owner Batches: a range the backend has not uploaded (batch not drawn) is widened", async () => {
  const { bench, entities, owners } = await grove();
  const state = oakState(bench.scene);
  state.updateRanges.length = 0; // the first full upload happened
  owners.setOwnerState(entities[0].id, 0.5, false);
  owners.flush();
  const [range] = state.updateRanges;
  const first = { start: range.start, end: range.start + range.count };
  // The batch is not drawn (culled): the backend keeps the range, and the next write adds to it.
  owners.setOwnerState(entities[3].id, 0.5, false);
  owners.flush();
  assertEquals(state.updateRanges, [range]);
  assert(range.start <= first.start && range.start + range.count >= first.end, "first kept");
  assert(range.count > first.end - first.start, "the second write added");
  bench.content.dispose();
});

Deno.test("Owner Batches: a pending whole-buffer upload is not shrunk by a later write", async () => {
  const { bench, entities, owners } = await grove();
  const state = oakState(bench.scene);
  // The full upload of the settle is still pending (never drawn).
  assertEquals(state.updateRanges.length, 1);
  assertEquals(state.updateRanges[0].count, state.array.length, "the whole buffer");
  owners.setOwnerState(entities[2].id, 0.5, false);
  owners.flush();
  assertEquals(state.updateRanges.length, 1);
  assertEquals([state.updateRanges[0].start, state.updateRanges[0].count], [
    0,
    state.array.length,
  ]);
  bench.content.dispose();
});

Deno.test("Owner Batches: an unchanged fractional fade uploads nothing (float32 compare)", async () => {
  const { bench, entities, owners } = await grove();
  const state = oakState(bench.scene);
  const fade = 0.1 + 0.2; // not a float32
  owners.setOwnerState(entities[1].id, fade, false);
  owners.flush();
  state.updateRanges.length = 0;
  const version = state.version;
  for (let frame = 0; frame < 3; frame++) {
    owners.setOwnerState(entities[1].id, fade, false);
    owners.flush();
  }
  assertEquals(state.version, version, "no upload while the camera stands still");
  assertEquals(state.updateRanges.length, 0);
  bench.content.dispose();
});

Deno.test("Owner Batches: sync uploads a moved owner's matrices without a state flush", async () => {
  const { bench, entities } = await grove();
  const oak = (bench.scene.children as Any[]).find((child: Any) =>
    String(child.name).includes("tree.layered-oak") && child.count > 0
  );
  const version = oak.instanceMatrix.version;
  entities[0].transform.position.x += 1; // inside its cell
  bench.content.sync({ x: 0, y: 0, z: 0 });
  assert(oak.instanceMatrix.version > version, "uploaded with no Impostor renderer flush");
  bench.content.dispose();
});
