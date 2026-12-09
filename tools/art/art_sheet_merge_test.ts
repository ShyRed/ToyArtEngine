/**
 * `art:sheet --merge` (M21 contract §17.3, §20.2): partial sheets merge into one set of cells and
 * failures; a cell captured twice or a foreign file fails; the cell PNGs are read back.
 *
 * @module
 */

import { assertEquals, assertRejects, assertThrows } from "@std/assert";
import { writePng } from "../visual/png_encode.ts";
import { solidImage } from "../visual/rgba_image.ts";
import {
  mergePartialIndexes,
  type PartialSheetIndex,
  readPartialSheets,
  type SheetIndexCell,
} from "./art_sheet_merge.ts";

function cell(subject: string, quality: string): SheetIndexCell {
  return {
    subject,
    quality,
    renderer: "webgl2",
    adapter: "SwiftShader",
    backend: "webgl2",
    file: `cells/${subject}-${quality}.png`,
    capturedAt: "2026-12-09T00:00:00.000Z",
    loadReport: null,
  };
}

function index(
  cells: SheetIndexCell[],
  failed: PartialSheetIndex["failed"] = [],
): PartialSheetIndex {
  return { format: "toyart-art-sheet", renderer: "webgl2", cells, failed };
}

Deno.test("partial sheets merge into the union of their cells and failures", () => {
  const merged = mergePartialIndexes([
    { dir: "glade-low", index: index([cell("lookGlade", "low")]) },
    {
      dir: "glade-high",
      index: index([cell("lookGlade", "high"), cell("lookGlade", "ultra")], [
        { subject: "editor", message: "TAE9724" },
      ]),
    },
  ]);
  assertEquals(merged.renderer, "webgl2");
  assertEquals(merged.cells.map((c) => `${c.dir}:${c.subject}-${c.quality}`), [
    "glade-low:lookGlade-low",
    "glade-high:lookGlade-high",
    "glade-high:lookGlade-ultra",
  ]);
  assertEquals([...merged.failed], [["editor", "TAE9724"]]);
});

Deno.test("a cell in two partial sheets, or a file that is no sheet, fails the merge", () => {
  assertThrows(
    () =>
      mergePartialIndexes([
        { dir: "a", index: index([cell("lookMeadow", "low")]) },
        { dir: "b", index: index([cell("lookMeadow", "low")]) },
      ]),
    Error,
    "lookMeadow at low is in both a and b",
  );
  assertThrows(
    () => mergePartialIndexes([{ dir: "x", index: { ...index([]), format: "other" } }]),
    Error,
    "not an Art Review sheet",
  );
});

Deno.test("readPartialSheets reads every subfolder's index and cell PNGs", async () => {
  const root = await Deno.makeTempDir();
  try {
    const dir = new URL(`file:///${root.replace(/\\/g, "/").replace(/^\//, "")}/`);
    await assertRejects(() => readPartialSheets(dir), Error, "no art-sheet.json");
    for (const [name, quality] of [["part-a", "low"], ["part-b", "high"]]) {
      const folder = new URL(`${name}/`, dir);
      await Deno.mkdir(new URL("cells/", folder), { recursive: true });
      await writePng(
        new URL(`cells/lookDesert-${quality}.png`, folder),
        solidImage(4, 2, [9, 9, 9]),
      );
      await Deno.writeTextFile(
        new URL("art-sheet.json", folder),
        JSON.stringify(index([cell("lookDesert", quality)])),
      );
    }
    const merged = await readPartialSheets(dir);
    assertEquals(merged.cells.map((c) => c.quality), ["low", "high"]);
    assertEquals([merged.cells[0].image.width, merged.cells[0].image.height], [4, 2]);
    assertEquals(merged.failures.size, 0);
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});
