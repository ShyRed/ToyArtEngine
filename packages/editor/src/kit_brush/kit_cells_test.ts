/** The Kit brush's pure cell math (M11 §13.1): cells under points, Bresenham lines, edits. */

import { assertEquals } from "@std/assert";
import {
  cellAtPoint,
  cellCenter,
  cellLine,
  editCells,
  type KitCell,
  sortedCellKeys,
} from "./kit_cells.ts";

const cell = (x: number, y: number, z: number, piece: KitCell["piece"] = "auto"): KitCell => ({
  x,
  y,
  z,
  piece,
  rotation: 0,
});

Deno.test("cellAtPoint rounds to cells centred on multiples of the cell size", () => {
  assertEquals(cellAtPoint({ x: 0.4, y: 3, z: -0.6 }, "xz", 1, 2), { x: 0, y: 2, z: -1 });
  assertEquals(cellAtPoint({ x: 1.6, y: 0, z: 0.4 }, "xz", 0.5, 0), { x: 3, y: 0, z: 1 });
  assertEquals(cellAtPoint({ x: -0.2, y: 2.6, z: 9 }, "xy", 1, 5), { x: 0, y: 3, z: 0 });
  assertEquals(Object.is(cellAtPoint({ x: -0.2, y: 0, z: 0 }, "xz", 1, 0).x, -0), false);
});

Deno.test("cellCenter is the inverse of cellAtPoint at the centre", () => {
  assertEquals(cellCenter({ x: 2, y: 3, z: -1 }, "xz", 0.5, 0.25), { x: 1, y: 0.75, z: -0.5 });
  assertEquals(cellCenter({ x: 2, y: 3, z: 0 }, "xy", 0.5, 0.25), { x: 1, y: 1.5, z: 0 });
});

Deno.test("cellLine fills every cell between two samples (Bresenham, both ends)", () => {
  const keys = (cells: readonly { x: number; y: number; z: number }[]) =>
    cells.map((c) => `${c.x},${c.y},${c.z}`);
  assertEquals(keys(cellLine({ x: 0, y: 1, z: 0 }, { x: 3, y: 1, z: 0 }, "xz")), [
    "0,1,0",
    "1,1,0",
    "2,1,0",
    "3,1,0",
  ]);
  assertEquals(keys(cellLine({ x: 2, y: 0, z: 2 }, { x: 0, y: 0, z: 0 }, "xz")), [
    "2,0,2",
    "1,0,1",
    "0,0,0",
  ]);
  const steep = cellLine({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 4 }, "xz");
  assertEquals(steep.length, 5);
  assertEquals(steep[4], { x: 1, y: 0, z: 4 });
  for (let i = 1; i < steep.length; i++) {
    const step = Math.abs(steep[i].x - steep[i - 1].x) + Math.abs(steep[i].z - steep[i - 1].z);
    assertEquals(step <= 2, true, "consecutive cells touch");
  }
  assertEquals(keys(cellLine({ x: 0, y: 0, z: 0 }, { x: 0, y: -2, z: 0 }, "xy")), [
    "0,0,0",
    "0,-1,0",
    "0,-2,0",
  ]);
  assertEquals(keys(cellLine({ x: 5, y: 5, z: 5 }, { x: 5, y: 5, z: 5 }, "xz")), ["5,5,5"]);
});

Deno.test("editCells keeps cells sorted by (y, z, x) and unique; added replaces, removed erases", () => {
  const before = [cell(0, 0, 0), cell(1, 0, 0)];
  const after = editCells(before, [cell(1, 0, 0, "wall"), cell(-1, 0, 0), cell(0, 1, 0)], [
    { x: 0, y: 0, z: 0 },
    { x: 9, y: 9, z: 9 },
  ]);
  assertEquals(after, [cell(-1, 0, 0), cell(1, 0, 0, "wall"), cell(0, 1, 0)]);
  assertEquals(editCells(after, [cell(2, 0, -1), cell(2, 0, -1)], []).map((c) => c.x), [
    2,
    -1,
    1,
    0,
  ]);
  assertEquals(before.length, 2, "the input is not changed");
});

Deno.test("sortedCellKeys drops piece and rotation and duplicates", () => {
  assertEquals(sortedCellKeys([cell(1, 0, 0), cell(0, 0, 0), cell(1, 0, 0, "wall")]), [
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 },
  ]);
});
