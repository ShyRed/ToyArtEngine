/**
 * The World Map's geometry (M13 §16.2): zoom stays within ±16..±64 Chunks, Chunk squares and
 * canvas points map both ways around the ring centre, rings outline Chebyshev squares, the Player
 * marker sits at its World Position, and a click teleports to the Chunk's centre 2 m above the
 * terrain.
 */

import { assertEquals } from "@std/assert";
import {
  cellSize,
  chunkAtPoint,
  chunkRect,
  clampZoom,
  onMap,
  ringRect,
  stepZoom,
  teleportTarget,
  type WorldMapView,
  worldPoint,
} from "./world_map_model.ts";

const VIEW: WorldMapView = { center: { x: 10, z: -3 }, zoom: 16, width: 330, height: 330 };

Deno.test("zoom steps between ±16 and ±64 Chunks", () => {
  assertEquals(stepZoom(16, 1), 32);
  assertEquals(stepZoom(32, 1), 64);
  assertEquals(stepZoom(64, 1), 64);
  assertEquals(stepZoom(32, -1), 16);
  assertEquals(stepZoom(16, -1), 16);
  assertEquals([clampZoom(3), clampZoom(500), clampZoom(Number.NaN)], [16, 64, 16]);
});

Deno.test("Chunk squares and canvas points map both ways", () => {
  assertEquals(cellSize(VIEW), 10); // 330 px / 33 Chunks
  assertEquals(chunkRect(VIEW, VIEW.center), { x: 160, y: 160, size: 10 });
  assertEquals(chunkRect(VIEW, { x: 11, z: -5 }), { x: 170, y: 140, size: 10 });
  assertEquals(chunkAtPoint(VIEW, 165, 165), VIEW.center);
  assertEquals(chunkAtPoint(VIEW, 175, 141), { x: 11, z: -5 });
  assertEquals(chunkAtPoint(VIEW, 0, 0), { x: -6, z: -19 });
  assertEquals([onMap(VIEW, { x: -6, z: -19 }), onMap(VIEW, { x: 27, z: -3 })], [true, false]);
});

Deno.test("rings outline Chebyshev squares around the centre", () => {
  assertEquals(ringRect(VIEW, 0), { x: 160, y: 160, size: 10 });
  assertEquals(ringRect(VIEW, 3), { x: 130, y: 130, size: 70 });
});

Deno.test("the Player marker sits at its World Position", () => {
  // The centre Chunk (10, -3) spans x 640..704, z -192..-128; its middle is the canvas centre.
  assertEquals(worldPoint(VIEW, { x: 672, z: -160 }), { x: 165, y: 165 });
  assertEquals(worldPoint(VIEW, { x: 736, z: -160 }), { x: 175, y: 165 });
});

Deno.test("a teleport lands at the Chunk's centre 2 m above the terrain", () => {
  assertEquals(teleportTarget({ x: 2, z: -1 }, (x, z) => x / 10 + z / 100), {
    x: 160,
    y: 16 - 0.32 + 2,
    z: -32,
  });
  assertEquals(teleportTarget({ x: 0, z: 0 }, () => null), { x: 32, y: 2, z: 32 });
});
