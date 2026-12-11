/**
 * Sliced Impostor bakes after the first playable Frame (M23 contract §8.2, §9.3) without a GPU:
 * generated trees, a recording renderer and a Generation Cache stand-in that always misses. A
 * species bakes its 64 views over 8 Frames of 8 views, inside the recompile-guard exemption, and
 * is cached once; a re-bake keeps the old atlas until the new one is complete; the warm-up bakes
 * nothing and lends a blank atlas so the card draws; a spent shared budget holds the slice; the
 * drain finishes the bake in progress at once.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { IMPOSTOR_GRID } from "../../impostors/impostor_views.ts";
import { qualitySettings } from "../../quality.ts";
import { FrameBakeBudget } from "../bakes/frame_bake_budget.ts";
import { generatedBench } from "../generated/generated_test_kit.ts";
import type { Any } from "../grass/grass_material.ts";
import { KEY_MOOD_DIRECTION_USER_DATA } from "../lighting_rig.ts";
import { three } from "../particles/renderable_test_kit.ts";
import { atlasBytes } from "./impostor_atlas.ts";
import { IMPOSTOR_VIEWS_PER_FRAME } from "./impostor_baker.ts";
import type { ImpostorAtlasStore } from "./impostor_cache.ts";
import { ImpostorRenderer } from "./impostor_renderer.ts";

const SETTINGS = qualitySettings("high");
/** Far beyond the Impostor distance: a ready instance draws only its card. */
const FAR_CAMERA = { x: 0, y: 2, z: 600 };

/** A renderer that counts view renders and reads back blank atlases. */
function recordingRenderer() {
  const renderer = {
    renders: 0,
    autoClear: true,
    getRenderTarget: () => null,
    setRenderTarget() {},
    getClearColor: (color: Any) => color,
    getClearAlpha: () => 1,
    setClearColor() {},
    clear() {},
    render() {
      renderer.renders++;
    },
    readRenderTargetPixelsAsync: (_target: Any, _x: number, _y: number, w: number, h: number) =>
      Promise.resolve(new Uint8Array(w * h * 4)),
  };
  return renderer;
}

/** A Generation Cache stand-in that misses every lookup and counts the saves. */
function missingStore() {
  const store = {
    loads: 0,
    saves: 0,
    load(): Promise<null> {
      store.loads++;
      return Promise.resolve(null);
    },
    save(): Promise<void> {
      store.saves++;
      return Promise.resolve();
    },
  };
  return store;
}

/** Lets pending cache answers and saves land. */
const answers = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * A budget the slices never exhaust (its owner begins no Frame and nothing is spent), so the slice
 * counts do not depend on the test machine's speed.
 */
class UnlimitedBudget extends FrameBakeBudget {
  override spend(): void {}
}

function setup(options: { budget?: FrameBakeBudget } = {}) {
  const bench = generatedBench();
  const world = bench.sim.world;
  const key: Any = new (three as Any).DirectionalLight();
  key.name = "toyart:keyLight";
  const mood = { x: 0, y: Math.sin(Math.PI / 3), z: Math.cos(Math.PI / 3) };
  key.userData[KEY_MOOD_DIRECTION_USER_DATA] = mood;
  key.position.set(0, 50, 30);
  bench.scene.add(key as never, key.target as never);
  const renderer = recordingRenderer();
  const store = missingStore();
  const exemption = { open: 0, slices: 0 };
  const impostors = new ImpostorRenderer(three, renderer, bench.scene, world, {
    settings: SETTINGS,
    backend: "webgpu",
    store: store as unknown as ImpostorAtlasStore,
    owners: bench.content.drawables.owners,
    budget: options.budget ?? new UnlimitedBudget(),
    bakeExemption: {
      begin: () => {
        exemption.open++;
        exemption.slices++;
      },
      end: () => exemption.open--,
    },
  });
  impostors.start();
  const dispose = () => {
    impostors.dispose();
    bench.content.dispose();
  };
  return { bench, world, mood, renderer, store, exemption, impostors, dispose };
}

/** A tree whose species missed the cache in the Level warm-up's lookups. */
async function missedTree(context: ReturnType<typeof setup>) {
  const { bench, world, impostors, store } = context;
  const tree = world.spawn({ transform: {}, recipe: { recipe: "tree.layered-oak", seed: 1 } });
  await bench.settle();
  await impostors.loadCached();
  assertEquals(store.loads, 1, "one lookup, missed");
  return tree;
}

const VIEWS = IMPOSTOR_GRID * IMPOSTOR_GRID;

Deno.test("a miss bakes after the first playable Frame: 64 views over 8 Frames, cached once", async () => {
  const context = setup();
  const { renderer, store, exemption, impostors } = context;
  await missedTree(context);
  assertEquals(VIEWS / IMPOSTOR_VIEWS_PER_FRAME, 8);
  const perFrame: number[] = [];
  for (let frame = 0; frame < 8; frame++) {
    const before = renderer.renders;
    impostors.frame(FAR_CAMERA);
    perFrame.push(renderer.renders - before);
    if (frame < 7) {
      assertEquals(impostors.stats.instances, 0, "no card until the atlas is complete");
      assertEquals(impostors.stats.atlasBytes, 0);
    }
  }
  assertEquals(perFrame, [8, 8, 8, 8, 8, 8, 8, 8]);
  assertEquals(impostors.stats.instances, 1, "the complete atlas draws the card");
  assertEquals(impostors.stats.atlasBytes, atlasBytes(SETTINGS.impostorViewSize));
  assertEquals(exemption.open, 0);
  assert(exemption.slices >= 8, "every slice renders inside the exemption");
  await answers();
  assertEquals(store.saves, 1, "read back and cached once, when every view is drawn");
  impostors.frame(FAR_CAMERA);
  await answers();
  assertEquals([renderer.renders, store.saves], [VIEWS, 1], "nothing more to bake");
  context.dispose();
});

Deno.test("a re-bake keeps showing the old atlas until the new one is complete", async () => {
  const context = setup();
  const { mood, renderer, store, impostors } = context;
  await missedTree(context);
  for (let frame = 0; frame < 8; frame++) impostors.frame(FAR_CAMERA);
  await answers();
  assertEquals(impostors.stats.instances, 1);
  const bytes = impostors.stats.atlasBytes;

  mood.y = Math.sin(Math.PI / 6); // the Mood's key drops 30°: every species re-bakes
  mood.z = Math.cos(Math.PI / 6);
  impostors.frame(FAR_CAMERA); // asks the cache for the new look
  await answers(); // missed
  const start = renderer.renders;
  for (let frame = 0; frame < 8; frame++) {
    impostors.frame(FAR_CAMERA);
    assertEquals(impostors.stats.instances, 1, "the old card keeps drawing");
    assertEquals(impostors.stats.atlasBytes, bytes);
  }
  assertEquals(renderer.renders - start, VIEWS);
  await answers();
  assertEquals(store.saves, 2, "the new look is cached once");
  context.dispose();
});

Deno.test("the warm-up's hidden Frames bake nothing and lend a blank atlas to the card", async () => {
  const context = setup();
  const { renderer, impostors } = context;
  await missedTree(context);
  impostors.warmUp = true;
  for (let frame = 0; frame < 3; frame++) impostors.frame(FAR_CAMERA);
  assertEquals(renderer.renders, 0, "no GPU bake inside the warm-up (M23 §8.2)");
  assertEquals(impostors.stats.instances, 1, "the card draws (its pipeline compiles)");
  assertEquals(impostors.stats.atlasBytes, 0, "the blank atlas is no species atlas");
  impostors.warmUp = false;
  impostors.startDeferred();
  impostors.frame(FAR_CAMERA);
  assertEquals(impostors.stats.instances, 0, "the blank atlas is taken back");
  assertEquals(renderer.renders, IMPOSTOR_VIEWS_PER_FRAME, "the bake starts after the warm-up");
  context.dispose();
});

Deno.test("a shared bake budget spent by the Texture Bakes holds the Impostor slice", async () => {
  const budget = new FrameBakeBudget();
  const context = setup({ budget });
  const { renderer, impostors } = context;
  await missedTree(context);
  budget.beginFrame();
  budget.spend(10); // a Texture Bake took 10 ms: this Frame closed, three rest Frames
  impostors.frame(FAR_CAMERA);
  for (let frame = 0; frame < 3; frame++) {
    budget.beginFrame();
    impostors.frame(FAR_CAMERA);
  }
  assertEquals(renderer.renders, 0, "the Frame and its rest Frames hold the slice");
  budget.beginFrame();
  impostors.frame(FAR_CAMERA);
  assertEquals(renderer.renders, IMPOSTOR_VIEWS_PER_FRAME);
  context.dispose();
});

Deno.test("the drain finishes the bake in progress at once", async () => {
  const context = setup();
  const { renderer, store, impostors } = context;
  await missedTree(context);
  impostors.frame(FAR_CAMERA);
  assertEquals(renderer.renders, IMPOSTOR_VIEWS_PER_FRAME);
  await impostors.whenIdle();
  assertEquals(renderer.renders, VIEWS, "the rest of the views, no view twice");
  assertEquals(store.saves, 1);
  assertEquals(impostors.pending, 0);
  assertEquals(impostors.stats.atlasBytes, atlasBytes(SETTINGS.impostorViewSize));
  context.dispose();
});

Deno.test("an owner change while a species bakes keeps the bake's meshes whole until it ends", async () => {
  const context = setup();
  const { bench, world, renderer, impostors } = context;
  await missedTree(context);
  const owners = bench.content.drawables.owners;
  const meshes = owners.speciesMeshes("tree.layered-oak#1") as Any[];
  impostors.frame(FAR_CAMERA); // the bake begins from these meshes
  assertEquals(renderer.renders, IMPOSTOR_VIEWS_PER_FRAME);
  world.spawn({
    transform: { position: { x: 8, y: 0, z: 0 } },
    recipe: { recipe: "tree.layered-oak", seed: 1 },
  });
  await bench.settle(); // a new owner of the species: its bake meshes are invalidated
  assert(owners.speciesMeshes("tree.layered-oak#1")[0] !== meshes[0], "the next bake builds anew");
  for (const mesh of meshes) {
    assert(mesh.geometry.getAttribute("position") !== undefined, "held: shared attributes stay");
    assert(mesh.geometry.getIndex() !== null);
  }
  for (let frame = 1; frame < 8; frame++) impostors.frame(FAR_CAMERA);
  assertEquals(renderer.renders, VIEWS, "the bake went on, no view twice");
  assertEquals(impostors.stats.instances, 2, "its atlas was adopted");
  for (const mesh of meshes) {
    assertEquals(mesh.geometry.getAttribute("position"), undefined, "freed once the bake ended");
  }
  context.dispose();
});

Deno.test("after a seed change the new species bakes once its meshes land, not before", async () => {
  const context = setup();
  const { bench, renderer, impostors } = context;
  const tree = await missedTree(context);
  for (let frame = 0; frame < 8; frame++) impostors.frame(FAR_CAMERA);
  assertEquals(renderer.renders, VIEWS);
  tree.recipe.seed = 4;
  for (let frame = 0; frame < 3; frame++) {
    impostors.frame(FAR_CAMERA); // the old species' instances still draw: nothing to bake yet
    await answers();
  }
  assertEquals(renderer.renders, VIEWS, "no bake from no meshes");
  await bench.settle();
  impostors.frame(FAR_CAMERA); // asks the cache for the new species
  await answers(); // missed
  for (let frame = 0; frame < 8; frame++) impostors.frame(FAR_CAMERA);
  assertEquals(renderer.renders, 2 * VIEWS, "the new species baked from its own meshes");
  assertEquals(impostors.stats.instances, 1, "and draws its card");
  context.dispose();
});
