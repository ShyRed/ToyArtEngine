/** Contact sheet layout (M11 §14.1). */

import { assertEquals, assertThrows } from "@std/assert";
import { solidImage } from "../visual/rgba_image.ts";
import { contactSheet, SHEET_GUTTER, sheetGrid } from "./contact_sheet.ts";

Deno.test("the grid is near-square with columns ≥ rows", () => {
  assertEquals(sheetGrid(1), { columns: 1, rows: 1 });
  assertEquals(sheetGrid(4), { columns: 2, rows: 2 });
  assertEquals(sheetGrid(5), { columns: 3, rows: 2 });
  assertEquals(sheetGrid(9), { columns: 3, rows: 3 });
  assertEquals(sheetGrid(10), { columns: 4, rows: 3 });
});

Deno.test("cells are laid out row-major between gutters", () => {
  const colors: [number, number, number][] = [[255, 0, 0], [0, 255, 0], [0, 0, 255]];
  const sheet = contactSheet(colors.map((c) => solidImage(4, 4, c)), 4, [9, 9, 9]);
  assertEquals(sheet.width, 2 * 4 + 3 * SHEET_GUTTER);
  assertEquals(sheet.height, 2 * 4 + 3 * SHEET_GUTTER);
  const at = (
    x: number,
    y: number,
  ) => [...sheet.rgba.subarray((y * sheet.width + x) * 4, (y * sheet.width + x) * 4 + 4)];
  assertEquals(at(0, 0), [9, 9, 9, 255]);
  assertEquals(at(SHEET_GUTTER, SHEET_GUTTER), [255, 0, 0, 255]);
  assertEquals(at(2 * SHEET_GUTTER + 4, SHEET_GUTTER + 3), [0, 255, 0, 255]);
  assertEquals(at(SHEET_GUTTER, 2 * SHEET_GUTTER + 4), [0, 0, 255, 255]);
  // The fourth grid slot stays gutter-colored.
  assertEquals(at(2 * SHEET_GUTTER + 5, 2 * SHEET_GUTTER + 5), [9, 9, 9, 255]);
});

Deno.test("a cell of the wrong size is refused", () => {
  assertThrows(() => contactSheet([solidImage(3, 4, [0, 0, 0])], 4, [0, 0, 0]), Error, "cell 0");
});
