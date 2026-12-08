/**
 * Kit Grid content (§9.5, §11.1, §12.4, §12.5): the Kit Set is resolved with the grid's seed (the
 * colliders' resolution), a cell size outside the piece's range is drawn at the grid's cell size,
 * and duplicated or unsorted cells (TAE7913) draw one instance per cell.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertNotEquals } from "@std/assert";
import { type RecipeDocument, recipesOf } from "@toyart/procgen";
import { resolveRecipe } from "@toyart/procgen/generators";
import { generatorsOf } from "../scatter/world_generators.ts";
import type { Object3D } from "../three_types.ts";
import { generatedBench } from "./generated_test_kit.ts";

type Cell = { x: number; y: number; z: number; piece: "auto"; rotation: number };

function line(length: number): Cell[] {
  return Array.from({ length }, (_, x) => ({ x, y: 0, z: 0, piece: "auto", rotation: 0 }));
}

function area(size: number): Cell[] {
  const cells: Cell[] = [];
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) cells.push({ x, y: 0, z, piece: "auto", rotation: 0 });
  }
  return cells;
}

/** A Project Kit Set whose wall height is a range (sampled with the seed). */
const TALL_WALL: RecipeDocument = {
  type: "recipe",
  formatVersion: 1,
  name: "kit.ranged-wall-test",
  doc: "Test: a wall Kit Set with a ranged height.",
  tags: ["kit", "test"],
  generator: "kitPiece",
  generatorVersion: 2,
  extends: null,
  seed: null,
  params: { piece: "wall", tiling: "line", height: [1, 2], thickness: 0.3 },
  steps: [],
};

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

Deno.test("kit grid content: pieces use the Kit Set resolved with the grid's seed", async () => {
  const bench = generatedBench();
  const world = bench.sim.world;
  const library = recipesOf(world);
  library.register(TALL_WALL, "project");
  const generators = generatorsOf(world);
  const height = (seed: number) =>
    resolveRecipe(library, generators, TALL_WALL.name, { seed }).params.height as number;
  assertNotEquals(height(7), height(0), "the range samples differently per seed");
  const grid = world.spawn({
    transform: {},
    kitGrid: { kit: TALL_WALL.name, seed: 7, cells: line(24) },
  });
  await bench.settle();
  const entries = bench.content.drawables.instanced.entriesOf(grid.id);
  assert(entries.length > 0);
  for (const entry of entries) {
    // The colliders' box height (kitSetShape resolves with `seed: kitGrid.seed`).
    assertAlmostEquals(entry.mesh.bounds.max.y, height(7), 1e-4);
  }
  bench.content.dispose();
});

for (const cellSize of [0.25, 6]) {
  Deno.test(`kit grid content: cell size ${cellSize} draws pieces over the whole cell`, async () => {
    const bench = generatedBench();
    const world = bench.sim.world;
    const grid = world.spawn({
      transform: {},
      kitGrid: { kit: "kit.wood-floor", cellSize, cells: area(6) },
    });
    await bench.settle();
    const meshes = bench.content.drawables.instanced.meshesOf(grid.id);
    const entries = bench.content.drawables.instanced.entriesOf(grid.id);
    assert(meshes.length > 0);
    for (const mesh of meshes) {
      const entry = entries.find((item) => mesh.name.includes(`:${item.key}:`))!;
      const { min, max } = entry.mesh.bounds;
      const m = mesh.instanceMatrix.array;
      // The colliders' footprint (kitGridBoxes) is cellSize × cellSize per cell.
      assertAlmostEquals((max.x - min.x) * m[0], cellSize, cellSize * 0.02);
      assertAlmostEquals((max.z - min.z) * m[10], cellSize, cellSize * 0.02);
      assertEquals(m[5], 1, "heights are not scaled");
    }
    bench.content.dispose();
  });
}

Deno.test("kit grid content: duplicated and unsorted cells draw one instance per cell", async () => {
  const bench = generatedBench();
  const world = bench.sim.world;
  const grid = world.spawn({ transform: {}, kitGrid: { kit: "kit.hedge", cells: line(24) } });
  await bench.settle();
  const clean = drawnVertices(bench.scene);
  assert(clean > 0);
  grid.kitGrid.cells = [...line(24).reverse(), line(24)[5]];
  await bench.settle();
  assertEquals(drawnVertices(bench.scene), clean, "TAE7913: deduplicated and sorted");
  bench.content.dispose();
});

Deno.test("kit grid content: a key left and painted again before the new tiling shows keeps its mesh", async () => {
  const bench = generatedBench();
  const world = bench.sim.world;
  const grid = world.spawn({ transform: {}, kitGrid: { kit: "kit.stone-path", cells: area(6) } });
  await bench.settle();
  const before = drawnVertices(bench.scene);
  const meshes = new Set(
    bench.content.drawables.instanced.entriesOf(grid.id).map((entry) => entry.mesh),
  );
  assert(before > 0 && meshes.size > 0);
  // A lone cell needs a mesh not cached yet: its tiling waits for it, the 6 x 6 one stays drawn.
  grid.kitGrid.cells = area(1);
  bench.content.sync({ x: 0, y: 0, z: 0 });
  // Painted back before that mesh arrived: the drawn keys must keep their meshes (a key never
  // serves two mesh objects), so no job and no "mesh key in use" failure.
  grid.kitGrid.cells = area(6);
  await bench.settle();
  assertEquals(drawnVertices(bench.scene), before);
  for (const entry of bench.content.drawables.instanced.entriesOf(grid.id)) {
    assert(meshes.has(entry.mesh), "the drawn mesh of a key is reused");
  }
  bench.content.dispose();
});

Deno.test("kit grid content: a drawn mesh key always names one mesh object", async () => {
  const bench = generatedBench();
  const world = bench.sim.world;
  const drawables = bench.content.drawables;
  const seen = new Map<string, unknown>();
  const setOwner = drawables.setOwner.bind(drawables);
  drawables.setOwner = (owner, placements) => {
    for (const placement of placements) {
      const earlier = seen.get(placement.meshKey);
      assert(earlier === undefined || earlier === placement.mesh, placement.meshKey);
      seen.set(placement.meshKey, placement.mesh);
    }
    setOwner(owner, placements);
  };
  const grid = world.spawn({ transform: {}, kitGrid: { kit: "kit.stone-path", cells: area(6) } });
  await bench.settle();
  // The area's keys leave the tiling (the drawables may still hold them until the swap lands)...
  grid.kitGrid.cells = line(6);
  await bench.settle();
  // ...and come back: regenerated meshes must not reuse the keys of the earlier objects.
  grid.kitGrid.cells = area(6);
  await bench.settle();
  assert(bench.content.drawables.instanced.entriesOf(grid.id).length > 0);
  bench.content.dispose();
});
