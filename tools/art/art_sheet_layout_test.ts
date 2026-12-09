/**
 * The Art Review sheet's layout and drawing (M21 contract §17.3, §20.1): rows per subject, columns
 * per Quality, a label strip under each cell, no overlaps, Quality-free subjects in the first
 * column, and a composed sheet that shows each capture where its cell is and a reason panel for a
 * cell without one.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { solidImage } from "../visual/rgba_image.ts";
import { blit, composeSheet, scaleImage, SHEET_EMPTY_CELL } from "./sheet_image.ts";
import { LABEL_STRIP_PX, layoutSheet, SHEET_GAP_PX, type SheetPlan } from "./sheet_layout.ts";

const PLAN: SheetPlan = {
  columns: ["low", "high", "ultra"],
  rows: [
    {
      subject: "lookVillage",
      cells: [
        { subject: "lookVillage", quality: "low", column: 0 },
        { subject: "lookVillage", quality: "high", column: 1 },
        { subject: "lookVillage", quality: "ultra", column: 2 },
      ],
    },
    { subject: "title", cells: [{ subject: "title", quality: "screen", column: 0 }] },
  ],
};

Deno.test("cells sit in rows per subject and columns per Quality, with a label strip", () => {
  const layout = layoutSheet(PLAN, 48, 27);
  assertEquals(layout.cells.length, 4);
  const [low, high, ultra, title] = layout.cells;
  assertEquals(low.y, high.y);
  assertEquals(high.y, ultra.y);
  assert(low.x < high.x && high.x < ultra.x);
  assertEquals(title.x, low.x, "a Quality-free subject uses the first column");
  assertEquals(title.y, low.y + 27 + LABEL_STRIP_PX + SHEET_GAP_PX);
  assertEquals(low.labelY, low.y + 27);
  assertEquals(low.label.text, "lookVillage low");
  assertEquals(layout.header.map((h) => h.text), ["low", "high", "ultra"]);
  assertEquals(layout.width, SHEET_GAP_PX + 3 * (48 + SHEET_GAP_PX));
  assertEquals(layout.height, title.labelY + LABEL_STRIP_PX + SHEET_GAP_PX);
});

Deno.test("no two cells overlap, label strips included", () => {
  const cells = layoutSheet(PLAN, 48, 27).cells;
  for (const a of cells) {
    for (const b of cells) {
      if (a === b) continue;
      const apart = a.x + a.width <= b.x || b.x + b.width <= a.x ||
        a.labelY + LABEL_STRIP_PX <= b.y || b.labelY + LABEL_STRIP_PX <= a.y;
      assert(apart, `${a.label.text} overlaps ${b.label.text}`);
    }
  }
});

Deno.test("a cell outside the columns, a taken column or an empty size throws", () => {
  const outside: SheetPlan = {
    columns: ["low"],
    rows: [{ subject: "a", cells: [{ subject: "a", quality: "high", column: 1 }] }],
  };
  assertThrows(() => layoutSheet(outside, 10, 10), Error, "outside");
  const twice: SheetPlan = {
    columns: ["low"],
    rows: [{
      subject: "a",
      cells: [{ subject: "a", quality: "low", column: 0 }, {
        subject: "a",
        quality: "x",
        column: 0,
      }],
    }],
  };
  assertThrows(() => layoutSheet(twice, 10, 10), Error, "taken");
  assertThrows(() => layoutSheet(PLAN, 0, 10), Error, "positive");
});

Deno.test("scaleImage averages boxes; blit clips", () => {
  const image = solidImage(4, 2, [0, 0, 0]);
  blit(image, solidImage(2, 2, [200, 100, 50]), 2, 0);
  const half = scaleImage(image, 2, 1);
  assertEquals([...half.rgba.slice(0, 3)], [0, 0, 0]);
  assertEquals([...half.rgba.slice(4, 7)], [200, 100, 50]);
  const mixed = scaleImage(image, 1, 1);
  assertEquals([...mixed.rgba.slice(0, 3)], [100, 50, 25]);
  blit(image, solidImage(3, 3, [9, 9, 9]), 3, 1); // must not throw
  assertEquals(image.rgba[(1 * 4 + 3) * 4], 9);
});

Deno.test("the composed sheet shows each capture in its cell and a panel for a missing one", () => {
  const layout = layoutSheet(PLAN, 48, 27);
  const red = solidImage(96, 54, [220, 30, 30]);
  const sheet = composeSheet(
    layout,
    (cell) => cell.quality === "ultra" ? { reason: "missing" } : red,
  );
  assertEquals([sheet.width, sheet.height], [layout.width, layout.height]);
  const pixel = (
    x: number,
    y: number,
  ) => [...sheet.rgba.slice((y * sheet.width + x) * 4, (y * sheet.width + x) * 4 + 3)];
  const [low, , ultra] = layout.cells;
  assertEquals(pixel(low.x + 24, low.y + 20), [220, 30, 30]);
  assertEquals(pixel(ultra.x + 46, ultra.y + 25), [...SHEET_EMPTY_CELL]);
});
