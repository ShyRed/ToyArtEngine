/**
 * Kit Grid tiling for render (§9.4, §11.1): every cell is one instance of its (piece, sides,
 * opening, variant) mesh key; rotated pieces ignore sides; the signature sees cell edits.
 *
 * @module
 */

import { assertEquals, assertNotEquals } from "@std/assert";
import type { ComponentData } from "@toyart/core";
import type { KitGrid } from "@toyart/procgen";
import { cellVariant, kitGridSignature, tileKitGrid } from "./kit_grid_tiling.ts";

type Grid = ComponentData<typeof KitGrid>;
type Cell = Grid["cells"][number];

function grid(cells: Cell[], overrides: Partial<Grid> = {}): Grid {
  return {
    kit: "kit.stone-path",
    plane: "xz",
    cellSize: 1,
    layerHeight: 0.5,
    seed: 7,
    cells,
    ...overrides,
  };
}

function cell(x: number, z: number, piece: Cell["piece"] = "auto", rotation = 0): Cell {
  return { x, y: 0, z, piece, rotation };
}

function sidesOf(groups: ReturnType<typeof tileKitGrid>): Set<number> {
  return new Set(groups.map((group) => group.overrides.sides));
}

Deno.test("kit tiling: a filled 20 × 20 area gives 400 instances over 9 side masks", () => {
  const cells: Cell[] = [];
  for (let z = 0; z < 20; z++) for (let x = 0; x < 20; x++) cells.push(cell(x, z));
  const groups = tileKitGrid(grid(cells), { tiling: "area", piece: "path", opening: "none" });
  const instances = groups.reduce((sum, group) => sum + group.transforms.length / 5, 0);
  assertEquals(instances, 400);
  assertEquals(sidesOf(groups).size, 9, "4 outer corners, 4 edges, center");
  for (const group of groups) {
    assertEquals(group.meshKey.startsWith("kit:kit.stone-path|path|"), true);
  }
});

Deno.test("kit tiling: a line outline gives corners and straights; positions follow the cells", () => {
  const cells: Cell[] = [];
  for (let z = 0; z < 20; z++) {
    for (let x = 0; x < 20; x++) {
      if (x === 0 || z === 0 || x === 19 || z === 19) cells.push(cell(x, z));
    }
  }
  const groups = tileKitGrid(grid(cells, { kit: "kit.hedge", cellSize: 2 }), {
    tiling: "line",
    piece: "wall",
    opening: "none",
  });
  assertEquals(sidesOf(groups).size, 6, "4 corner masks, 2 straight masks");
  const first = groups.find((group) => group.transforms[0] === 0 && group.transforms[2] === 0)!;
  assertEquals(first.overrides.cellSize, 2);
  const xs = groups.flatMap((group) => [...group.transforms.filter((_, i) => i % 5 === 0)]);
  assertEquals(Math.max(...xs), 38, "x · cellSize");
});

Deno.test("kit tiling: ramps ignore sides and turn by quarter turns; variants are 0..3", () => {
  const groups = tileKitGrid(grid([cell(0, 0, "ramp", 1), cell(1, 0, "ramp", 3)]), {
    tiling: "none",
    piece: "ramp",
    opening: "none",
  });
  const yaws = groups.flatMap((group) => [group.transforms[3]]);
  for (const group of groups) assertEquals(group.overrides.sides, 0);
  assertEquals(yaws.map((yaw) => Math.round(yaw / (Math.PI / 2))).sort(), [1, 3]);
  for (let x = 0; x < 20; x++) {
    const variant = cellVariant(7, x, 0, 0);
    assertEquals(variant >= 0 && variant < 4, true);
  }
});

Deno.test("kit tiling: the signature changes with a cell edit and stays for equal data", () => {
  const a = grid([cell(0, 0), cell(1, 0)]);
  assertEquals(kitGridSignature(a), kitGridSignature(grid([cell(0, 0), cell(1, 0)])));
  assertNotEquals(kitGridSignature(a), kitGridSignature(grid([cell(0, 0), cell(2, 0)])));
  assertNotEquals(
    kitGridSignature(grid([cell(0, 0, "ramp")])),
    kitGridSignature(grid([cell(0, 0, "roof")])),
  );
});
