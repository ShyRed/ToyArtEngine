/**
 * Tests of the `assets.e2e.ts` silhouette helpers on synthetic captures: a square drawn on a flat
 * background, with and without a dark one-pixel outline.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import type { RgbaImage } from "../../../tools/visual/rgba_image.ts";
import { changedMask, maskBounds, silhouetteEdge } from "./silhouette.ts";

const SIZE = 16;
const BACKGROUND = [120, 180, 90] as const;
const BODY = [240, 220, 200] as const;
const INK = [30, 30, 50] as const;

/** A flat capture, optionally with a body square at 4..11 (and a 1 px ink ring at its edge). */
function capture(body: "none" | "plain" | "outlined"): RgbaImage {
  const rgba = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const inside = body !== "none" && x >= 4 && x <= 11 && y >= 4 && y <= 11;
      const edge = inside && (x === 4 || x === 11 || y === 4 || y === 11);
      const color = !inside ? BACKGROUND : edge && body === "outlined" ? INK : BODY;
      rgba.set([...color, 255], (y * SIZE + x) * 4);
    }
  }
  return { width: SIZE, height: SIZE, rgba };
}

Deno.test("changedMask and maskBounds find the drawn square", () => {
  const mask = changedMask(capture("plain"), capture("none"));
  assertEquals(mask.reduce((sum, value) => sum + value, 0), 64);
  assertEquals(maskBounds(mask, SIZE), { x: 4, y: 4, width: 8, height: 8 });
  assertEquals(maskBounds(new Uint8Array(SIZE * SIZE), SIZE), null);
});

Deno.test("changedMask rejects captures of different sizes", () => {
  const small: RgbaImage = { width: 1, height: 1, rgba: new Uint8Array(4) };
  assertThrows(() => changedMask(capture("plain"), small), Error, "sizes differ");
});

Deno.test("silhouetteEdge: an outlined square has a dark edge, a plain lighter one does not", () => {
  const hidden = capture("none");
  const outlined = capture("outlined");
  const edge = silhouetteEdge(outlined, hidden, changedMask(outlined, hidden));
  // Top 60 % of 8 rows = 5 rows: the top edge (8 px) plus 2 side pixels on each of 4 rows.
  assertEquals(edge.pixels, 16);
  assertAlmostEquals(edge.darkShare, 1, 1e-12);
  const plain = capture("plain");
  assertEquals(silhouetteEdge(plain, hidden, changedMask(plain, hidden)).darkShare, 0);
});
