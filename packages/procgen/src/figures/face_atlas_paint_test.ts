import { assert, assertEquals, assertNotEquals } from "@std/assert";
import { paintFaceAtlas } from "./face_atlas_paint.ts";
import {
  FACE_ATLAS_CELL_PX,
  FACE_EXPRESSIONS,
  faceAtlasCacheKey,
  faceAtlasCell,
  faceAtlasCellPx,
} from "./face_atlas_spec.ts";

const CELL = 32;

/** Sum of one channel over one cell (cell index as in the atlas). */
function cellSum(pixels: Uint8Array, cell: number, channel: number, cellPx = CELL): number {
  const width = cellPx * 4;
  const left = (cell % 4) * cellPx;
  const bottom = Math.floor(cell / 4) * cellPx;
  let sum = 0;
  for (let y = 0; y < cellPx; y++) {
    for (let x = 0; x < cellPx; x++) sum += pixels[((bottom + y) * width + left + x) * 4 + channel];
  }
  return sum;
}

/** The pixels of one cell as a string (to compare cells). */
function cellKey(pixels: Uint8Array, cell: number): string {
  const parts: number[] = [];
  for (let channel = 0; channel < 4; channel++) parts.push(cellSum(pixels, cell, channel));
  return parts.join(",");
}

Deno.test("the atlas is 4 x 2 cells of RGBA8 and every expression has its own cell", () => {
  const pixels = paintFaceAtlas({ eyes: "dot", mouth: "smile" }, CELL);
  assertEquals(pixels.length, CELL * 4 * CELL * 2 * 4);
  const keys = FACE_EXPRESSIONS.map((expression) => cellKey(pixels, faceAtlasCell(expression)));
  assertEquals(new Set(keys).size, FACE_EXPRESSIONS.length);
  assertEquals(cellKey(pixels, 7), keys[0], "the spare cell repeats neutral");
  for (const expression of FACE_EXPRESSIONS) {
    assert(cellSum(pixels, faceAtlasCell(expression), 0) > 0, `${expression} has ink`);
  }
  assert(cellSum(pixels, faceAtlasCell("happy"), 2) > 0, "happy blushes");
  assertEquals(cellSum(pixels, faceAtlasCell("neutral"), 2), 0, "neutral does not blush");
  assert(cellSum(pixels, faceAtlasCell("neutral"), 1) > 0, "dot eyes sparkle");
});

Deno.test("eyes and mouths change the neutral cell; the same style paints the same bytes", () => {
  const dot = paintFaceAtlas({ eyes: "dot", mouth: "smile" }, CELL);
  const oval = paintFaceAtlas({ eyes: "oval", mouth: "smile" }, CELL);
  const line = paintFaceAtlas({ eyes: "dot", mouth: "line" }, CELL);
  assertNotEquals(cellKey(dot, 0), cellKey(oval, 0));
  assertNotEquals(cellKey(dot, 0), cellKey(line, 0));
  assertEquals(paintFaceAtlas({ eyes: "dot", mouth: "smile" }, CELL), dot);
});

Deno.test("cell sizes follow the detail and keys name style and size", () => {
  assertEquals([0, 1, 2, 3].map(faceAtlasCellPx), [...FACE_ATLAS_CELL_PX]);
  assertEquals([...FACE_ATLAS_CELL_PX], [64, 128, 128, 256]);
  assertEquals(faceAtlasCellPx(9), 256);
  assertEquals(
    faceAtlasCacheKey({ eyes: "oval", mouth: "open" }, 128),
    "face-atlas@1:oval:open:128",
  );
});
