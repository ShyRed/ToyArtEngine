/**
 * Nav Maps (M16 contract §10.2): add, replace and remove grids, the shared cell size (TAE7601),
 * walkability lookups and the version counter.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createNavMap } from "./nav_map.ts";
import { createWalkableGrid } from "./walkable_grid.ts";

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
