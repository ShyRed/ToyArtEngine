/**
 * Nav Maps (M16 contract §10.2): add, replace and remove grids, the shared cell size (TAE7601),
 * walkability lookups and the version counter.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createNavMap } from "./nav_map.ts";
import { createWalkableGrid, walkableGridFromCritical } from "./walkable_grid.ts";

Deno.test("isWalkable reads the grid under a point and is false outside every grid", () => {
  const map = createNavMap();
  assertEquals(map.isWalkable(0, 0), false);
  const grid = createWalkableGrid({ originX: 0, originZ: 0, cellSize: 1, width: 4, depth: 2 });
  grid.cells[1 * 4 + 2] = 0; // column 2, row 1
  map.add("a", grid);
  assertEquals(map.isWalkable(0.5, 0.5), true);
  assertEquals(map.isWalkable(2.5, 1.5), false);
  assertEquals(map.isWalkable(4.01, 0.5), false);
  assertEquals(map.isWalkable(-0.01, 0.5), false);
  assertEquals(map.isWalkable(0, 0), true, "a cell owns its −x/−z edges");
});

Deno.test("add replaces the grid of a key, remove forgets it, and version counts both", () => {
  const map = createNavMap();
  const open = createWalkableGrid({ originX: 0, originZ: 0, cellSize: 1, width: 2, depth: 2 });
  const shut = createWalkableGrid({
    originX: 0,
    originZ: 0,
    cellSize: 1,
    width: 2,
    depth: 2,
    fill: 0,
  });
  map.add("chunk", open);
  assertEquals(map.version, 1);
  map.add("chunk", shut);
  assertEquals([map.version, map.isWalkable(0.5, 0.5)], [2, false]);
  map.remove("chunk");
  map.remove("chunk");
  assertEquals([map.version, map.isWalkable(0.5, 0.5)], [3, false]);
});

Deno.test("overlapping grids answer in key order, whatever order they were added in", () => {
  const a = createWalkableGrid({ originX: 0, originZ: 0, cellSize: 1, width: 2, depth: 2 });
  const b = createWalkableGrid({
    originX: 0,
    originZ: 0,
    cellSize: 1,
    width: 2,
    depth: 2,
    fill: 0,
  });
  const first = createNavMap();
  first.add("a", a);
  first.add("b", b);
  const second = createNavMap();
  second.add("b", b);
  second.add("a", a);
  assertEquals(first.isWalkable(0.5, 0.5), true);
  assertEquals(second.isWalkable(0.5, 0.5), true);
});

Deno.test("grids of one map share a cell size (TAE7601); an emptied map takes a new one", () => {
  const map = createNavMap();
  map.add("a", createWalkableGrid({ originX: 0, originZ: 0, cellSize: 0.5, width: 2, depth: 2 }));
  const error = assertThrows(() =>
    map.add("b", createWalkableGrid({ originX: 4, originZ: 0, cellSize: 1, width: 2, depth: 2 }))
  );
  assert(isToyArtError(error, "TAE7601"), String(error));
  map.add("a", createWalkableGrid({ originX: 0, originZ: 0, cellSize: 1, width: 2, depth: 2 }));
  map.remove("a");
  map.add("c", createWalkableGrid({ originX: 0, originZ: 0, cellSize: 2, width: 1, depth: 1 }));
  assertEquals(map.isWalkable(1, 1), true);
  const broken = {
    originX: 0,
    originZ: 0,
    cellSize: 2,
    width: 2,
    depth: 2,
    cells: new Uint8Array(3),
  };
  assert(isToyArtError(assertThrows(() => map.add("d", broken)), "TAE7601"));
});

/**
 * Walkable Data of a 300 mm Chunk grid (214 cells per side, 64.2 m): every cell walkable except the
 * overhanging last column, which the server reads past the Chunk edge as blocked layout.
 */
function chunkData300(): { cellSizeMm: number; width: number; depth: number; cells: Uint8Array } {
  const width = Math.ceil(64000 / 300);
  const cells = new Uint8Array(width * width).fill(1);
  for (let row = 0; row < width; row++) cells[row * width + width - 1] = 0;
  return { cellSizeMm: 300, width, depth: width, cells };
}

Deno.test("an overhanging Chunk grid column never shadows the next Chunk's cells", () => {
  const map = createNavMap();
  map.add("0,0", walkableGridFromCritical(chunkData300(), { x: 0, z: 0 }));
  map.add("1,0", walkableGridFromCritical(chunkData300(), { x: 1, z: 0 }));
  map.add("0,1", walkableGridFromCritical(chunkData300(), { x: 0, z: 1 }));
  // x in [64, 64.2) is inside Chunk (0,0)'s blocked overhang and Chunk (1,0)'s first cell.
  assert(map.isWalkable(64.1, 10));
  assert(map.isWalkable(10, 64.1));
  // Chunk (0,0)'s own last full cell still answers.
  assert(map.isWalkable(63.7, 10));
  // Past every Chunk's extent: outside the map.
  assertEquals(map.isWalkable(128.1, 10), false);
});
