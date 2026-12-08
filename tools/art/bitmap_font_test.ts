/**
 * The 5 × 7 font of the Art Review sheet (M21 contract §17.3, §20.1): every glyph is 7 rows of 5
 * columns, letters and digits are distinct, text measures and draws at a scale, clips at the
 * image edge, and long labels are shortened to fit.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { solidImage } from "../visual/rgba_image.ts";
import {
  drawText,
  fitText,
  FONT_CHARACTERS,
  GLYPH_ADVANCE,
  GLYPH_HEIGHT,
  GLYPH_WIDTH,
  glyphRows,
  hasGlyph,
  textHeight,
  textWidth,
} from "./bitmap_font.ts";

/** Ink pixels (pure white) of an image drawn on black. */
function inkCount(image: { rgba: Uint8Array }): number {
  let count = 0;
  for (let i = 0; i < image.rgba.length; i += 4) if (image.rgba[i] === 255) count++;
  return count;
}

Deno.test("every glyph is 7 rows of 5 columns of # and .", () => {
  for (const char of FONT_CHARACTERS) {
    const rows = glyphRows(char);
    assertEquals(rows.length, GLYPH_HEIGHT, char);
    for (const row of rows) {
      assertEquals(row.length, GLYPH_WIDTH, char);
      assert(/^[#.]+$/.test(row), `${char}: ${row}`);
    }
  }
});

Deno.test("letters, digits and label punctuation exist and look different", () => {
  const needed = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 -_.:/=(),+%";
  for (const char of needed) assert(hasGlyph(char), char);
  assert(hasGlyph("a"), "lower case maps to upper case");
  assertEquals(glyphRows("q"), glyphRows("Q"));
  const shapes = new Set([...needed].map((char) => glyphRows(char).join("|")));
  assertEquals(shapes.size, needed.length, "no two glyphs share a shape");
  assert(!hasGlyph("§"));
  assertEquals(glyphRows("§").join(""), glyphRows("¶").join(""), "unknown: one box");
});

Deno.test("text measures by advance and scale", () => {
  assertEquals(textWidth(""), 0);
  assertEquals(textWidth("A"), GLYPH_WIDTH);
  assertEquals(textWidth("AB"), GLYPH_ADVANCE + GLYPH_WIDTH);
  assertEquals(textWidth("AB", 3), (GLYPH_ADVANCE + GLYPH_WIDTH) * 3);
  assertEquals(textHeight(2), 14);
});

Deno.test("drawText inks the glyph pixels at the scale, clipped to the image", () => {
  const image = solidImage(20, 10, [0, 0, 0]);
  drawText(image, "I", 0, 0, [255, 255, 255]);
  const ink = glyphRows("I").join("").split("").filter((c) => c === "#").length;
  assertEquals(inkCount(image), ink);
  const scaled = solidImage(40, 20, [0, 0, 0]);
  drawText(scaled, "I", 0, 0, [255, 255, 255], 2);
  assertEquals(inkCount(scaled), ink * 4);
  const clipped = solidImage(4, 4, [0, 0, 0]);
  drawText(clipped, "WWW", -2, -2, [255, 255, 255], 3); // must not throw
  assert(inkCount(clipped) > 0);
  assertEquals(clipped.rgba.length, 4 * 4 * 4);
});

Deno.test("fitText shortens a label to the width with a trailing ..", () => {
  assertEquals(fitText("LOW", 100), "LOW");
  const fitted = fitText("LOOKVILLAGE ULTRA", textWidth("LOOKVIL.."));
  assertEquals(fitted, "LOOKVIL..");
  assert(textWidth(fitted) <= textWidth("LOOKVIL.."));
  assertEquals(fitText("ABC", 1), "");
});
