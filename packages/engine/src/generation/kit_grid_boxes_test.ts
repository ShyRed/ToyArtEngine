/**
 * Kit Grid collider boxes (M11 contract §12.4): `area` cells merge into one box per row run,
 * `line` cells get arms of the Kit Set's thickness, `none` pieces and explicit ramps get the cell
 * footprint, every box is the Kit Set's height tall on its layer, and the `xy` plane maps the
 * height onto +Z.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import {
  type KitColliderBox,
  kitGridBoxes,
  type KitGridCell,
  type KitGridLayout,
  type KitSetShape,
} from "./kit_grid_boxes.ts";

const PATH: KitSetShape = { tiling: "area", piece: "path", height: 0.2, thickness: 0.25 };
const HEDGE: KitSetShape = { tiling: "line", piece: "wall", height: 0.9, thickness: 0.6 };
const STAIRS: KitSetShape = { tiling: "none", piece: "stair", height: 1, thickness: 0.25 };

function cell(x: number, z: number, y = 0, piece: KitGridCell["piece"] = "auto"): KitGridCell {
  return { x, y, z, piece };
}

function grid(cells: readonly KitGridCell[], plane: "xz" | "xy" = "xz"): KitGridLayout {
  return { plane, cellSize: 1, layerHeight: 0.5, cells };
}

/** Boxes as [center x, y, z, size x, y, z], rounded, sorted (order is not part of the contract). */
function rows(boxes: readonly KitColliderBox[]): number[][] {
  const round = (value: number) => Math.round(value * 1000) / 1000;
  return boxes
    .map((b) => [b.center.x, b.center.y, b.center.z, b.size.x, b.size.y, b.size.z].map(round))
    .sort((a, b) => a[2] - b[2] || a[0] - b[0] || a[1] - b[1]);
}

Deno.test("area cells merge into one box per row run of the same layer", () => {
  // Row z = 0: x 0..2 (one run); row z = 1: x 0 and x 2 (two runs); layer 1: x 0.
  const cells = [cell(0, 0), cell(1, 0), cell(2, 0), cell(0, 1), cell(2, 1), cell(0, 0, 1)];
  assertEquals(rows(kitGridBoxes(grid(cells), PATH)), [
    [0, 0.6, 0, 1, 0.2, 1],
    [1, 0.1, 0, 3, 0.2, 1],
    [0, 0.1, 1, 1, 0.2, 1],
    [2, 0.1, 1, 1, 0.2, 1],
  ]);
});

Deno.test("a filled 20 × 20 area is 20 boxes, one per row", () => {
  const cells: KitGridCell[] = [];
  for (let z = 0; z < 20; z++) for (let x = 0; x < 20; x++) cells.push(cell(x, z));
  const boxes = kitGridBoxes(grid(cells), PATH);
  assertEquals(boxes.length, 20);
  for (const box of boxes) assertEquals(box.size.x, 20);
});

Deno.test("line cells get arms toward their connections; north is −Z on xz", () => {
  // An L: (0,0) east to (1,0), and (0,0) north to (0,-1). (0,0) is a corner with N and E arms.
  const boxes = kitGridBoxes(grid([cell(0, -1), cell(0, 0), cell(1, 0)]), HEDGE);
  assertEquals(
    rows(boxes),
    [
      [0, 0.45, -0.9, 0.6, 0.9, 0.8], // (0,-1): one arm south to its edge
      [0.1, 0.45, 0, 0.8, 0.9, 0.6], // (0,0): east arm
      [0.9, 0.45, 0, 0.8, 0.9, 0.6], // (1,0): one arm west
      [0, 0.45, -0.1, 0.6, 0.9, 0.8], // (0,0): north arm
    ].sort((a, b) => a[2] - b[2] || a[0] - b[0] || a[1] - b[1]),
  );
});

Deno.test("a straight line cell spans the whole cell and an isolated one is a post", () => {
  const straight = kitGridBoxes(grid([cell(-1, 0), cell(0, 0), cell(1, 0)]), HEDGE);
  const middle = straight.find((b) => b.center.x === 0)!;
  assertEquals(middle.size, { x: 1, y: 0.9, z: 0.6 });
  const [post] = kitGridBoxes(grid([cell(5, 5)]), HEDGE);
  assertEquals(rows([post]), [[5, 0.45, 5, 0.6, 0.9, 0.6]]);
});

Deno.test("none tiling and explicit ramps get one box of the cell footprint", () => {
  assertEquals(rows(kitGridBoxes(grid([cell(0, 0), cell(1, 0)]), STAIRS)), [
    [0, 0.5, 0, 1, 1, 1],
    [1, 0.5, 0, 1, 1, 1],
  ]);
  const mixed = kitGridBoxes(grid([cell(0, 0), cell(1, 0, 0, "ramp")]), PATH);
  assertEquals(rows(mixed), [[0, 0.1, 0, 1, 0.2, 1], [1, 0.1, 0, 1, 0.2, 1]]);
  assertEquals(mixed.length, 2, "the ramp does not join the floor run");
});

Deno.test("the xy plane matches render: cells at (x·cellSize, y·cellSize, 0), upright along +Y", () => {
  const boxes = kitGridBoxes(
    {
      plane: "xy",
      cellSize: 0.5,
      layerHeight: 2,
      cells: [cell(0, 0), cell(1, 0), cell(0, 0, 2)],
    },
    PATH,
  );
  // (x, y) = (0, 0) and (1, 0): one run of two along x on layer 0; (0, 2) one cell size per layer up.
  assertEquals(boxes.length, 2);
  assertAlmostEquals(boxes[0].center.x, 0.25);
  assertAlmostEquals(boxes[0].center.y, 0.1);
  assertEquals(boxes[0].center.z, 0);
  assertEquals(boxes[0].size, { x: 1, y: 0.2, z: 0.5 });
  assertEquals(boxes[1].center.x, 0);
  assertAlmostEquals(boxes[1].center.y, 1.1);
  assertEquals(boxes[1].size, { x: 0.5, y: 0.2, z: 0.5 });
});
