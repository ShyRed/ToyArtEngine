/**
 * The Kit brush's paint plane (M11 §13.1): xz at the height layer for topDown and full3d, xy at
 * the depth layer for sideScroller; the cell under a screen ray; the grid a stroke paints into.
 */

import { assertEquals } from "@std/assert";
import { spawnEntitiesCommand } from "../commands/entity_commands.ts";
import { headlessGame } from "../editor_test_support.ts";
import {
  cellCorners,
  cellUnderRay,
  findKitGrid,
  type KitGridTarget,
  planeOfPerspective,
} from "./brush_plane.ts";
import { kitGridEntry } from "./kit_commands.ts";

const XZ: KitGridTarget = {
  uid: "g",
  origin: { x: 10, y: 1, z: 0 },
  plane: "xz",
  cellSize: 0.5,
  layerHeight: 0.5,
};
const XY: KitGridTarget = {
  uid: "h",
  origin: { x: 0, y: 0, z: -6 },
  plane: "xy",
  cellSize: 1,
  layerHeight: 0.5,
};

Deno.test("the Perspective picks the plane: xy for sideScroller, xz otherwise", () => {
  assertEquals(planeOfPerspective("sideScroller"), "xy");
  assertEquals(planeOfPerspective("topDown"), "xz");
  assertEquals(planeOfPerspective("full3d"), "xz");
});

Deno.test("a downward ray hits the xz plane at the layer height, in the grid's local frame", () => {
  const down = (x: number, z: number) => ({
    origin: { x, y: 20, z },
    direction: { x: 0, y: -1, z: 0 },
  });
  assertEquals(cellUnderRay(down(11.1, -0.9), XZ, 0), { x: 2, y: 0, z: -2 });
  // A slanted ray meets layer 2 (y = 1 + 2 × 0.5 = 2) earlier than layer 0.
  const slanted = { origin: { x: 10, y: 4, z: 0 }, direction: { x: 1, y: -1, z: 0 } };
  assertEquals(cellUnderRay(slanted, XZ, 2), { x: 4, y: 2, z: 0 });
  assertEquals(cellUnderRay(slanted, XZ, 0), { x: 6, y: 0, z: 0 });
  const up = { origin: { x: 0, y: 5, z: 0 }, direction: { x: 0, y: 1, z: 0 } };
  assertEquals(cellUnderRay(up, XZ, 0), null, "the plane is behind the ray");
});

Deno.test("a forward ray hits the xy plane at the depth layer", () => {
  const ray = { origin: { x: 2.4, y: 3.6, z: 10 }, direction: { x: 0, y: 0, z: -1 } };
  assertEquals(cellUnderRay(ray, XY, 7), { x: 2, y: 4, z: 0 });
  const parallel = { origin: { x: 0, y: 0, z: 10 }, direction: { x: 1, y: 0, z: 0 } };
  assertEquals(cellUnderRay(parallel, XY, 0), null);
});

Deno.test("cellCorners outline the cell's square on the paint plane", () => {
  assertEquals(cellCorners({ x: 2, y: 1, z: 0 }, XZ), [
    { x: 10.75, y: 1.5, z: -0.25 },
    { x: 11.25, y: 1.5, z: -0.25 },
    { x: 11.25, y: 1.5, z: 0.25 },
    { x: 10.75, y: 1.5, z: 0.25 },
  ]);
  assertEquals(cellCorners({ x: 0, y: 0, z: 0 }, XY)[2], { x: 0.5, y: 0.5, z: -6 });
});

Deno.test("findKitGrid matches the Kit Set, the plane and, for xy, the depth", async () => {
  const game = await headlessGame();
  try {
    const grid = (uid: string, kit: string, plane: "xz" | "xy", depth = 0) =>
      kitGridEntry({ uid, kit, plane, cellSize: 1, layerHeight: 0.5, depth });
    spawnEntitiesCommand([
      grid("b-path", "kit.stone-path", "xz"),
      grid("a-path", "kit.stone-path", "xz"),
      grid("hedge", "kit.hedge", "xz"),
      grid("side", "kit.hedge", "xy", -6),
    ]).do(game.world);
    game.world.flush();
    assertEquals(findKitGrid(game.world, "kit.stone-path", "xz", 0)?.uid, "a-path");
    assertEquals(findKitGrid(game.world, "kit.stone-path", "xy", 0), null);
    assertEquals(findKitGrid(game.world, "kit.hedge", "xy", -6)?.origin, { x: 0, y: 0, z: -6 });
    assertEquals(findKitGrid(game.world, "kit.hedge", "xy", 0), null);
  } finally {
    game.stop();
  }
});
