/**
 * The generated drawables (§11.2–§11.5, §11.8): an owner's swap is atomic across the instanced and
 * Static paths (a piece moving between them is drawn exactly once on every Frame), content applied
 * in a Frame is placed in that Frame, new draws are built one per apply step and staged at
 * instance count 0 until the swap, recolors stay one task per mesh, a moving single-instance
 * owner is drawn by loose meshes and never starves its Chunk, `hidden` and the editor's hide state
 * apply to Static Batch items, and generated content is pickable.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { EntityId } from "@toyart/core";
import type { GeneratedMesh, GenerationPool } from "@toyart/procgen";
import { generatedMesh, roundedBox } from "@toyart/procgen/generators";
import { ColorResolver } from "../color_resolver.ts";
import { three } from "../particles/renderable_test_kit.ts";
import { Picker } from "../../picking/pick.ts";
import type { Object3D } from "../three_types.ts";
import { GeneratedDrawables } from "./generated_drawables.ts";
import {
  type GeneratedBench,
  generatedBench,
  recordingGeneratedMaterials,
} from "./generated_test_kit.ts";
import type { GeneratedPlacement } from "./generated_types.ts";

const ORIGIN = { x: 0, y: 0, z: 0 };

function box(slot = "cream"): GeneratedMesh {
  return generatedMesh([roundedBox({ slot, family: "clay", size: { x: 1, y: 1, z: 1 } })], []);
}

/** `count` instances of `mesh` along +X, 3 m apart. */
function placement(key: string, mesh: GeneratedMesh, count: number, x0 = 0): GeneratedPlacement {
  const transforms = new Float32Array(count * 5);
  const ranks = new Float32Array(count);
  for (let index = 0; index < count; index++) {
    transforms[index * 5] = x0 + index * 3;
    transforms[index * 5 + 4] = 1;
    ranks[index] = (index + 0.5) / count;
  }
  return { meshKey: key, mesh, transforms, tints: null, ranks, thins: false, fades: false };
}

/** Vertices drawn by the visible meshes of the scene (instanced: × count). */
function drawnVertices(object: Object3D): number {
  if (!object.visible) return 0;
  let total = 0;
  const mesh = object as unknown as {
    isMesh?: boolean;
    isInstancedMesh?: boolean;
    count?: number;
    geometry?: { getAttribute(name: string): { count: number } | undefined };
  };
  if (mesh.isMesh === true && mesh.geometry !== undefined) {
    const vertices = mesh.geometry.getAttribute("position")?.count ?? 0;
    total += mesh.isInstancedMesh === true ? vertices * (mesh.count ?? 0) : vertices;
  }
  for (const child of object.children) total += drawnVertices(child);
  return total;
}

/** Syncs one Frame (50 ms) and lets pool results arrive. */
async function frame(bench: GeneratedBench, origin = ORIGIN): Promise<void> {
  bench.content.sync(origin);
  bench.clock.time += 50;
  await new Promise((resolve) => setTimeout(resolve, 0));
}

Deno.test("drawables: a piece moving between instanced and Static is drawn exactly once", async () => {
  const bench = generatedBench();
  const drawables = bench.content.drawables;
  const owner = bench.sim.world.spawn({ transform: {} });
  const mesh = box();
  drawables.setOwner(owner, [placement("A", mesh, 2), placement("B", mesh, 1, 20)]);
  await bench.settle();
  const three_ = drawnVertices(bench.scene);
  const vertices = three_ / 3;
  assert(vertices > 0);
  for (const [counts, expected] of [[1, 2], [2, 3]] as const) {
    const previous = drawnVertices(bench.scene);
    drawables.setOwner(owner, [placement("A", mesh, counts), placement("B", mesh, 1, 20)]);
    for (let index = 0; index < 100 && (drawables.busy || index < 3); index++) {
      await frame(bench);
      const drawn = drawnVertices(bench.scene);
      assert(
        drawn === previous || drawn === expected * vertices,
        `frame ${index}: ${drawn / vertices} pieces drawn, expected ${
          previous / vertices
        } or ${expected}`,
      );
    }
    assertEquals(drawnVertices(bench.scene), expected * vertices);
  }
  bench.content.dispose();
  assertEquals(bench.materials.live, 0);
});

Deno.test("drawables: content applied in a Frame is placed at its owner, hidden or not", () => {
  const bench = generatedBench();
  const drawables = bench.content.drawables;
  const world = bench.sim.world;
  const shown = world.spawn({ transform: { position: { x: 10, y: 0, z: 0 } } });
  const hidden = world.spawn({ transform: { position: { x: 10, y: 0, z: 0 } }, hidden: {} });
  drawables.setOwner(shown, [placement("A", box(), 2)]);
  drawables.setOwner(hidden, [placement("A", box(), 2)].map((p) => ({ ...p, meshKey: "H" })));
  drawables.sync({ x: 1, y: 0, z: 0 });
  const [mesh] = drawables.instanced.meshesOf(shown.id);
  assertEquals([mesh.position.x, mesh.visible], [9, true]);
  const [hiddenMesh] = drawables.instanced.meshesOf(hidden.id);
  assertEquals(hiddenMesh.visible, false, "never one visible Frame");
  bench.content.dispose();
});

Deno.test("drawables: new draws are built one per step, staged at count 0 until the swap", () => {
  const sim = generatedBench().sim;
  const style = sim.world.resource("style");
  const framePalette = Float64Array.from(style.paletteVector.values);
  const scene = new three.Scene();
  const materials = recordingGeneratedMaterials();
  let time = 0;
  const drawables = new GeneratedDrawables({
    three,
    world: sim.world,
    scene,
    materials,
    colors: new ColorResolver(),
    palette: () => ({ style, framePalette, revision: 0 }),
    pool: () => ({}) as GenerationPool,
    now: () => time += 10, // every apply step spends the whole budget: one step per Frame
    decorDensity: 1,
  });
  const owner = sim.world.spawn({ transform: {} });
  drawables.setOwner(owner, [placement("A", box(), 2), placement("B", box("mint"), 3)]);
  drawables.sync(ORIGIN); // colors (and bounding spheres) of both meshes
  assertEquals(scene.children.length, 0);
  drawables.sync(ORIGIN); // the first draw, staged
  const staged = scene.children as unknown as { count: number; boundingSphere: unknown }[];
  assertEquals(staged.map((mesh) => mesh.count), [0], "a staged draw draws nothing");
  assertEquals(drawables.instanced.has(owner.id), false);
  drawables.sync(ORIGIN); // the second draw, then the swap
  assertEquals(drawables.instanced.meshesOf(owner.id).map((mesh) => mesh.count), [2, 3]);
  assertEquals(scene.children.length, 2);
  for (const mesh of staged) assert(mesh.boundingSphere !== null);

  // A newer update replaces the content; dropped halfway, its staged draws are freed.
  drawables.setOwner(owner, [placement("C", box("coral"), 2), placement("D", box("lavender"), 2)]);
  drawables.sync(ORIGIN);
  drawables.sync(ORIGIN);
  assertEquals(scene.children.length, 3, "the old draws plus one staged");
  drawables.removeOwner(owner.id);
  assertEquals([scene.children.length, materials.live, drawables.cache.size], [0, 0, 0]);
  drawables.dispose();
});

Deno.test("drawables: palette changes every Frame keep one recolor task per mesh", () => {
  const sim = generatedBench().sim;
  const style = sim.world.resource("style");
  const framePalette = Float64Array.from(style.paletteVector.values);
  const cream = style.paletteVector.indexOf("cream") * 3;
  let revision = 0;
  let time = 0;
  const drawables = new GeneratedDrawables({
    three,
    world: sim.world,
    scene: new three.Scene(),
    materials: recordingGeneratedMaterials(),
    colors: new ColorResolver(),
    palette: () => ({ style, framePalette, revision }),
    pool: () => ({}) as GenerationPool,
    now: () => time += 10, // every apply step spends the whole budget: one step per Frame
    decorDensity: 1,
  });
  for (let index = 0; index < 4; index++) {
    const owner = sim.world.spawn({ transform: {} });
    drawables.setOwner(owner, [placement(`mesh-${index}`, box(), 2)]);
  }
  for (let index = 0; index < 20; index++) drawables.sync(ORIGIN);
  assertEquals(drawables.queue.pending, 0);
  let most = 0;
  for (let index = 0; index < 100; index++) {
    revision++;
    framePalette[cream] = 0.5 + 0.05 * (index % 2);
    drawables.sync(ORIGIN);
    most = Math.max(most, drawables.queue.pending);
  }
  assert(most <= drawables.cache.size, `${most} tasks queued for ${drawables.cache.size} meshes`);
  drawables.dispose();
});

Deno.test("drawables: a moving single-instance owner is drawn loose and never starves its Chunk", async () => {
  const bench = generatedBench();
  const drawables = bench.content.drawables;
  const owner = bench.sim.world.spawn({ transform: {} });
  drawables.setOwner(owner, [placement("cart", box(), 1)]);
  await bench.settle();
  const vertices = drawnVertices(bench.scene);
  assert(drawables.statics.draws >= 1);
  let idleWhileMoving = false;
  for (let index = 0; index < 30; index++) {
    owner.transform.position.x += 0.25;
    await frame(bench);
    assert(drawables.statics.looseDraws > 0, "the moving owner is drawn by loose meshes");
    if (!drawables.busy) idleWhileMoving = true;
  }
  assert(idleWhileMoving, "the Chunk rebuilt without the moving owner, so nothing stays busy");
  assertEquals(drawables.statics.draws, 0, "the owner left its Chunk");
  assertEquals(drawnVertices(bench.scene), vertices, "drawn once, loose");
  await bench.settle();
  assertEquals(drawables.statics.looseDraws, 0, "at rest it is back in its Chunk");
  assert(drawables.statics.draws >= 1);
  assertEquals(drawnVertices(bench.scene), vertices);
  bench.content.dispose();
  assertEquals(bench.materials.live, 0);
});

Deno.test("drawables: hidden and editor-hidden owners leave their Static Batch", async () => {
  const bench = generatedBench();
  const drawables = bench.content.drawables;
  const world = bench.sim.world;
  const owner = world.spawn({ transform: {} });
  drawables.setOwner(owner, [placement("well", box(), 1)]);
  await bench.settle();
  const vertices = drawnVertices(bench.scene);
  assert(vertices > 0);
  world.add(owner, "hidden");
  await bench.settle();
  assertEquals(drawnVertices(bench.scene), 0, "`hidden` removes the item from the Chunk");
  world.remove(owner, "hidden");
  await bench.settle();
  assertEquals(drawnVertices(bench.scene), vertices);
  const editorHidden = new Set<EntityId>([owner.id]);
  bench.content.setEditorHidden(editorHidden);
  await bench.settle();
  assertEquals(drawnVertices(bench.scene), 0, "editor hide removes it too");
  editorHidden.clear();
  await bench.settle();
  assertEquals(drawnVertices(bench.scene), vertices);
  bench.content.dispose();
});

Deno.test("drawables: generated content is pickable by its owner Entity", async () => {
  const bench = generatedBench();
  const drawables = bench.content.drawables;
  const world = bench.sim.world;
  const single = world.spawn({ transform: { position: { x: 5, y: 0, z: 0 } } });
  const row = world.spawn({ transform: { position: { x: -10, y: 0, z: 0 } } });
  drawables.setOwner(single, [placement("house", box(), 1)]);
  drawables.setOwner(row, [placement("fence", box(), 2)]);
  await bench.settle();
  bench.scene.updateMatrixWorld(true);
  const candidates = [...bench.content.pickCandidates()];
  assertEquals(new Set(candidates.map((candidate) => candidate.id)), new Set([single.id, row.id]));
  const picker = new Picker(three);
  const down = { x: 0, y: -1, z: 0 };
  const accept = () => true;
  assertEquals(picker.pick(candidates, { x: 5, y: 10, z: 0 }, down, 100, accept)?.id, single.id);
  assertEquals(picker.pick(candidates, { x: -7, y: 10, z: 0 }, down, 100, accept)?.id, row.id);
  assertEquals(picker.pick(candidates, { x: 30, y: 10, z: 0 }, down, 100, accept), null);
  bench.content.dispose();
});
