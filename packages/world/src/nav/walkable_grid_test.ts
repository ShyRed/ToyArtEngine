/**
 * Walkable grids (M16 contract §10.2): construction, the Critical Data form and TAE7601.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createWalkableGrid, walkableGridFromCritical } from "./walkable_grid.ts";

Deno.test("createWalkableGrid fills every cell", () => {
  const grid = createWalkableGrid({ originX: -4, originZ: 2, cellSize: 0.5, width: 4, depth: 3 });
  assertEquals(grid.cells.length, 12);
  assert(grid.cells.every((cell) => cell === 1));
  const blocked = createWalkableGrid({
    originX: 0,
    originZ: 0,
    cellSize: 1,
    width: 2,
    depth: 2,
    fill: 0,
  });
  assert(blocked.cells.every((cell) => cell === 0));
});

Deno.test("walkableGridFromCritical places the grid at the Chunk's corner", () => {
  const cells = new Uint8Array(128 * 128).fill(1);
  const grid = walkableGridFromCritical(
    { cellSizeMm: 500, width: 128, depth: 128, cells },
    { x: -1, z: 2 },
  );
  assertEquals([grid.originX, grid.originZ, grid.cellSize], [-64, 128, 0.5]);
  assert(grid.cells === cells);
});

Deno.test("invalid grids fail with TAE7601", () => {
  for (
    const make of [
      () => createWalkableGrid({ originX: 0, originZ: 0, cellSize: 0, width: 1, depth: 1 }),
      () => createWalkableGrid({ originX: 0, originZ: 0, cellSize: 1, width: 1.5, depth: 1 }),
      () =>
        walkableGridFromCritical(
          { cellSizeMm: 500, width: 2, depth: 2, cells: new Uint8Array(3) },
          {
            x: 0,
            z: 0,
          },
        ),
    ]
  ) {
    const error = assertThrows(make);
    assert(isToyArtError(error, "TAE7601"), String(error));
  }
});
