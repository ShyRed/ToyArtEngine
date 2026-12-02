import { assertEquals } from "@std/assert";
import { autoTile, type KitCellKey, tileShape } from "./auto_tile.ts";
import { SIDE_EAST, SIDE_NORTH, SIDE_SOUTH, SIDE_WEST } from "./kit_piece_kinds.ts";

function countShapes(shapes: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const shape of shapes) counts[shape] = (counts[shape] ?? 0) + 1;
  return counts;
}

Deno.test("a filled 20 × 20 area: 4 outer corners, 72 edges, 324 centers (exit criterion 5)", () => {
  const cells: KitCellKey[] = [];
  for (let z = 0; z < 20; z++) for (let x = 0; x < 20; x++) cells.push({ x, y: 0, z });
  const masks = autoTile(cells, "xz", "area");
  const counts = countShapes([...masks].map((mask) => tileShape(mask, "area")));
  assertEquals(counts, { outerCorner: 4, edge: 72, center: 324 });
});

Deno.test("its outline with a line Kit Set: 4 corners and 72 straight cells", () => {
  const cells: KitCellKey[] = [];
  for (let z = 0; z < 20; z++) {
    for (let x = 0; x < 20; x++) {
      if (x === 0 || z === 0 || x === 19 || z === 19) cells.push({ x, y: 0, z });
    }
  }
  const masks = autoTile(cells, "xz", "line");
  assertEquals(countShapes([...masks].map((mask) => tileShape(mask, "line"))), {
    corner: 4,
    straight: 72,
  });
});

Deno.test("xz neighbours: north is −Z, other height layers do not connect", () => {
  const cells = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 1, y: 0, z: 0 }, {
    x: -1,
    y: 1,
    z: 0,
  }];
  const masks = autoTile(cells, "xz", "area");
  assertEquals(masks[0], SIDE_NORTH | SIDE_EAST);
  assertEquals(masks[1], SIDE_SOUTH);
  assertEquals(masks[2], SIDE_WEST);
  assertEquals(masks[3], 0);
});

Deno.test("xy neighbours: north is +Y; none tiling gives 0", () => {
  const cells = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 }];
  assertEquals([...autoTile(cells, "xy", "line")], [
    SIDE_NORTH | SIDE_SOUTH,
    SIDE_SOUTH,
    SIDE_NORTH,
  ]);
  assertEquals([...autoTile(cells, "xy", "none")], [0, 0, 0]);
});

Deno.test("tileShape classifies every mask", () => {
  assertEquals(tileShape(0, "line"), "isolated");
  assertEquals(tileShape(SIDE_EAST, "line"), "end");
  assertEquals(tileShape(SIDE_EAST | SIDE_WEST, "line"), "straight");
  assertEquals(tileShape(SIDE_NORTH | SIDE_WEST, "line"), "corner");
  assertEquals(tileShape(7, "line"), "tee");
  assertEquals(tileShape(15, "line"), "cross");
  assertEquals(tileShape(0, "area"), "single");
  assertEquals(tileShape(SIDE_SOUTH, "area"), "peninsula");
  assertEquals(tileShape(SIDE_NORTH | SIDE_SOUTH, "area"), "strip");
  assertEquals(tileShape(SIDE_SOUTH | SIDE_EAST, "area"), "outerCorner");
  assertEquals(tileShape(14, "area"), "edge");
  assertEquals(tileShape(15, "area"), "center");
});
