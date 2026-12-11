/**
 * The Impostor renderer (REN-39; M21 §13) without a GPU: generated trees from the generated-content
 * bench, the real three.js objects and a Generation Cache stand-in that always hits, so no species
 * is baked on the GPU. Covers the camera-space key light (turning the camera never re-bakes; one
 * Mood turn asks the cache once), hidden Entities (no card, hidden instances), the species of a
 * previous Level (their atlases freed), owners whose content lands later (counted as pending) and
 * the per-owner Owner Batch state the Frames write (M23 §4.4).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { EntityId } from "@toyart/core";
import { qualitySettings } from "../../quality.ts";
import { generatedBench } from "../generated/generated_test_kit.ts";
import type { Any } from "../grass/grass_material.ts";
import { KEY_MOOD_DIRECTION_USER_DATA } from "../lighting_rig.ts";
import { three } from "../particles/renderable_test_kit.ts";
import { atlasBytes, atlasSize } from "./impostor_atlas.ts";
import type { ImpostorAtlasStore, ImpostorCacheEntry } from "./impostor_cache.ts";
import { ImpostorRenderer } from "./impostor_renderer.ts";

const SETTINGS = qualitySettings("high");
/** Far beyond the Impostor distance: every ready instance draws only its card. */
const FAR_CAMERA = { x: 0, y: 2, z: 600 };

/** A Generation Cache stand-in that answers every lookup with a blank atlas. */
function hittingStore() {
  const store = {
    loads: 0,
    /** Answers delivered. */
    answered: 0,
    /** Answer after this many milliseconds (0: at once). */
    delayMs: 0,
    async load(_key: string, viewSize: number): Promise<ImpostorCacheEntry> {
      store.loads++;
      if (store.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, store.delayMs));
      store.answered++;
      const edge = atlasSize(viewSize);
      return {
        viewSize,
        offset: { x: 0, y: 1, z: 0 },
        radius: 2,
        pixels: new Uint8Array(edge * edge * 4),
      };
    },
    save: () => Promise.resolve(),
  };
  return store;
}

/** Lets pending cache answers land. */
const answers = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(options: { editorHidden?: (entity: EntityId) => boolean } = {}) {
  const bench = generatedBench();
  const world = bench.sim.world;
  const key: Any = new (three as Any).DirectionalLight();
  key.name = "toyart:keyLight";
  const mood = { x: 0, y: Math.sin(Math.PI / 3), z: Math.cos(Math.PI / 3) };
  key.userData[KEY_MOOD_DIRECTION_USER_DATA] = mood;
  key.position.set(0, 50, 30);
  bench.scene.add(key as never, key.target as never);
  const store = hittingStore();
  const impostors = new ImpostorRenderer(three, {}, bench.scene, world, {
    settings: SETTINGS,
    backend: "webgpu",
    store: store as unknown as ImpostorAtlasStore,
    owners: bench.content.drawables.owners,
    ...options,
  });
  impostors.start();
  return { bench, world, key, mood, store, impostors };
}

/** Runs `frames` Frames from far away, letting cache answers land between them. */
async function frames(impostors: ImpostorRenderer, count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    impostors.frame(FAR_CAMERA);
    await answers();
  }
}

Deno.test("ImpostorRenderer: turning the camera never re-bakes; one Mood turn asks the cache once", async () => {
  const { bench, world, key, mood, store, impostors } = setup();
  world.spawn({ transform: {}, recipe: { recipe: "tree.layered-oak", seed: 1 } });
  await bench.settle();
  await impostors.loadCached();
  assertEquals(store.loads, 1);
  await frames(impostors, 3);
  assertEquals(impostors.stats.instances, 1, "the far tree draws its card");

  // A camera-space key: the rig turns the world direction with the camera, the Mood's stays.
  key.position.set(30, 50, 0);
  await frames(impostors, 20);
  assertEquals(store.loads, 1, "a 90° camera turn neither re-bakes nor asks the cache");
  assertEquals(impostors.stats.instances, 1);

  mood.y = Math.sin(Math.PI / 6); // the Mood's key drops 30°
  mood.z = Math.cos(Math.PI / 6);
  await frames(impostors, 20);
  assertEquals(store.loads, 2, "one turn, one lookup");
  assertEquals(impostors.stats.instances, 1, "the re-baked card draws");
  impostors.dispose();
  bench.content.dispose();
});

Deno.test("ImpostorRenderer: settle gives every species its atlas at once, lookups in flight included (§16)", async () => {
  const { bench, world, mood, store, impostors } = setup();
  world.spawn({ transform: {}, recipe: { recipe: "tree.layered-oak", seed: 1 } });
  world.spawn({
    transform: { position: { x: 6, y: 0, z: 0 } },
    recipe: { recipe: "bush.clump", seed: 2 },
  });
  await bench.settle();
  await impostors.loadCached();
  await frames(impostors, 2);
  assertEquals(store.loads, 2);
  assertEquals(impostors.stats.instances, 2);

  // A Mood turn: play asks the cache for one species per Frame. One Frame starts the first
  // lookup; settle awaits it and asks for the other, so no atlas lands between two captures.
  mood.y = Math.sin(Math.PI / 6);
  mood.z = Math.cos(Math.PI / 6);
  store.delayMs = 50; // a slow IndexedDB answer
  impostors.frame(FAR_CAMERA);
  assertEquals(store.loads, 3, "one lookup in flight");
  store.delayMs = 0;
  await impostors.settle();
  assertEquals(store.loads, 4, "every species asked once");
  assertEquals(store.answered, 4, "settle returns once every answer landed");
  await frames(impostors, 5);
  assertEquals(store.loads, 4, "nothing left for the Frames after the settle");
  assertEquals(impostors.stats.instances, 2);
  impostors.dispose();
  bench.content.dispose();
});

Deno.test("ImpostorRenderer: pending counts drawn unbaked species and lookups; whenIdle drains (M24 impostor-bakes)", async () => {
  const { bench, world, mood, store, impostors } = setup();
  world.spawn({ transform: {}, recipe: { recipe: "tree.layered-oak", seed: 1 } });
  await bench.settle();
  await frames(impostors, 1); // finds the meshes and asks the cache
  await impostors.whenIdle();
  assertEquals(impostors.pending, 0);
  const completed = impostors.completed;
  assert(completed >= 1, String(completed));

  mood.y = Math.sin(Math.PI / 6); // a Mood turn: the species needs a new atlas
  mood.z = Math.cos(Math.PI / 6);
  store.delayMs = 30;
  impostors.frame(FAR_CAMERA); // one lookup in flight
  assertEquals(impostors.pending, 1);
  await impostors.whenIdle();
  assertEquals(impostors.pending, 0);
  assert(impostors.completed > completed, "the new answer counts");
  impostors.dispose();
  bench.content.dispose();
});

Deno.test("ImpostorRenderer: pending counts owners whose content landed after the last Frame (M24 impostor-bakes)", async () => {
  const { bench, world, store, impostors } = setup();
  world.spawn({ transform: {}, recipe: { recipe: "tree.layered-oak", seed: 1 } });
  world.flush();
  impostors.frame(FAR_CAMERA); // the generated content has drawn nothing yet
  await impostors.whenIdle();
  assertEquals(impostors.pending, 0, "not drawn, nothing to bake");
  const completed = impostors.completed;

  await bench.settle(); // the owner joins its Owner Batch between two Frames
  assertEquals(impostors.pending, 1, "a drawn owner's species waits for its atlas");
  await impostors.whenIdle();
  assertEquals(impostors.pending, 0);
  assert(impostors.completed > completed, "whenIdle asked the cache for the species");
  const loads = store.loads;
  await frames(impostors, 31);
  assertEquals(store.loads, loads, "nothing lands in the Frames after whenIdle");
  assertEquals(impostors.completed, completed + 1);
  impostors.dispose();
  bench.content.dispose();
});

Deno.test("ImpostorRenderer: a far owner's instances hide behind its card; a near one's draw (M23 §4.4)", async () => {
  const { bench, world, impostors } = setup();
  world.spawn({ transform: {}, recipe: { recipe: "tree.layered-oak", seed: 1 } });
  await bench.settle();
  await impostors.loadCached();
  const stats = { batches: 0, owners: 0, drawnOwners: 0 };
  const owners = bench.content.drawables.owners;
  await frames(impostors, 2);
  owners.writeStats(stats);
  assertEquals(stats.owners, 1);
  assertEquals(stats.drawnOwners, 0, "card only: the mesh instances are hidden");
  impostors.frame({ x: 0, y: 2, z: 5 });
  owners.writeStats(stats);
  assertEquals(stats.drawnOwners, 1, "near: the mesh draws");
  assert(stats.batches > 0);
  impostors.dispose();
  bench.content.dispose();
});

Deno.test("ImpostorRenderer: a hidden or editor-hidden Entity draws no card", async () => {
  const editorHidden = new Set<EntityId>();
  const { bench, world, impostors } = setup({ editorHidden: (id) => editorHidden.has(id) });
  const tree = world.spawn({ transform: {}, recipe: { recipe: "tree.layered-oak", seed: 1 } });
  await bench.settle();
  await impostors.loadCached();
  await frames(impostors, 2);
  assertEquals(impostors.stats.instances, 1);
  world.add(tree, "hidden", {});
  world.flush();
  await frames(impostors, 1);
  assertEquals(impostors.stats.instances, 0, "hidden");
  world.remove(tree, "hidden");
  world.flush();
  editorHidden.add(tree.id);
  await frames(impostors, 1);
  assertEquals(impostors.stats.instances, 0, "hidden by the editor");
  editorHidden.clear();
  await frames(impostors, 1);
  assertEquals(impostors.stats.instances, 1);
  impostors.dispose();
  bench.content.dispose();
});

Deno.test("ImpostorRenderer: the next Level's warm-up frees the species no Entity draws", async () => {
  const { bench, world, impostors } = setup();
  const oak = world.spawn({ transform: {}, recipe: { recipe: "tree.layered-oak", seed: 1 } });
  const bush = world.spawn({
    transform: { position: { x: 6, y: 0, z: 0 } },
    recipe: { recipe: "bush.clump", seed: 2 },
  });
  await bench.settle();
  await impostors.loadCached();
  assertEquals(impostors.stats.species, 2);
  assertEquals(impostors.stats.atlasBytes, 2 * atlasBytes(SETTINGS.impostorViewSize));

  world.despawn(oak); // Level B keeps only the bush
  world.flush();
  await bench.settle();
  await impostors.loadCached();
  assertEquals(impostors.stats.species, 1);
  assertEquals(impostors.stats.atlasBytes, atlasBytes(SETTINGS.impostorViewSize));
  assert(world.get(bush.id) !== undefined);
  impostors.dispose();
  bench.content.dispose();
});
