/**
 * Painting Kit Pieces in the editor (M11 §13.1, exit criterion 5; editor half), served by
 * `vite preview` like the other preview tests, on the topDown sandbox Level `topdownYard`:
 *
 * 1. F1 opens the editor; the "Kit Pieces" panel picks `kit.stone-path`, which activates the Kit
 *    brush on the `xz` plane; the docks are collapsed and the camera switched to the top view.
 * 2. One real pointer drag paints a 20 x 20 area: the stroke's cells are 400 and the Edit State's
 *    `kitGrid` cells auto-tile to 4 outerCorner, 72 edge and 324 center cells (tileShape of
 *    autoTile), and the hover outline is drawn.
 * 3. An Alt drag erases one row (a second undo step); Ctrl+Z restores the previous 400 cells in one
 *    step, and a second Ctrl+Z removes the grid the first stroke created.
 * 4. Ctrl+Shift+Z redoes the area; the Edit State's dump (what Save writes into the Level, M08 §12)
 *    holds the `kitGrid` Entity with the cells. `topdownYard` is a code Level without a Game server,
 *    so the dump is checked, as `editor.e2e.ts` does.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Page } from "playwright";
import { autoTile, tileShape } from "@toyart/procgen/generators";
import { waitUntilReady } from "./assets_page.ts";
import { baseUrl } from "./hello_scenario.ts";
import { launchSwiftShader } from "./sandbox_page.ts";
import {
  canvasBox,
  type CellGrid,
  cellPoint,
  editorState,
  kitBrush,
  measureCellGrid,
  openEditor,
  paintArea,
  pressShortcut,
  runCommand,
} from "./editor_page.ts";

const QUERY = "level=topdownYard&quality=low&renderer=webgl2&automation=1&debug=1";
const VIEWPORT = { width: 1280, height: 800 } as const;
/** Side of the painted square, cells. */
const SIDE = 20;
/** Screen size of a cell the test paints at (zoomed with the wheel until it fits), px. */
const MIN_CELL_PX = 8;
const MAX_CELL_PX = 24;

/** One painted cell of the dump. */
interface DumpCell {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly piece: string;
  readonly rotation: number;
}

/** The `kitGrid` Entities of the Edit State's dump (Stable ID, Kit Set, cells). */
function dumpedGrids(
  page: Page,
): Promise<{ uid: string; kit: string; cells: DumpCell[] }[]> {
  return page.evaluate(() => {
    // deno-lint-ignore no-window
    const dump = window.__toyart!.editor.dump() as {
      entities: readonly { id: string; kitGrid?: { kit: string; cells: DumpCell[] } }[];
    };
    return dump.entities.flatMap((entry) =>
      entry.kitGrid === undefined
        ? []
        : [{ uid: entry.id, kit: entry.kitGrid.kit, cells: entry.kitGrid.cells }]
    );
  });
}

/** Counts of tileShape(autoTile(cells)) for an area Kit Set. */
function shapeCounts(cells: readonly DumpCell[]): Record<string, number> {
  const counts: Record<string, number> = {};
  autoTile(cells, "xz", "area").forEach((sides) => {
    const shape = tileShape(sides, "area");
    counts[shape] = (counts[shape] ?? 0) + 1;
  });
  return counts;
}

/** Measures the cell grid at the canvas centre, zooming until a cell is 8-24 px wide. */
async function fittedGrid(page: Page): Promise<CellGrid> {
  const canvas = await canvasBox(page);
  const centre = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 };
  for (let attempt = 0; attempt < 30; attempt++) {
    const grid = await measureCellGrid(page, centre);
    const size = Math.min(Math.abs(grid.stepX), Math.abs(grid.stepY));
    if (size >= MIN_CELL_PX && size <= MAX_CELL_PX) return grid;
    await page.mouse.move(centre.x, centre.y);
    // Wheel down dollies away (cells shrink), up dollies toward the cursor.
    await page.mouse.wheel(0, size > MAX_CELL_PX ? 120 : -120);
  }
  throw new Error("could not zoom the top view to 8-24 px per cell");
}

Deno.test({
  name: "M11: the Kit brush paints a 20 x 20 area that auto-tiles, undoes in one step and saves",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await launchSwiftShader();
    try {
      const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
      page.setDefaultTimeout(120_000);
      const consoleErrors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") consoleErrors.push(m.text());
      });
      page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
      await page.goto(`${baseUrl}/?${QUERY}`);
      await waitUntilReady(page, consoleErrors);

      // 1. Pick the Kit Set; the brush becomes the active tool on the xz plane.
      await openEditor(page);
      await page.getByRole("tab", { name: "Kit Pieces" }).click();
      await page.locator('[data-editor-kit="kit.stone-path"]').click();
      const brush = await kitBrush(page);
      assertEquals([brush.kit, brush.mode, brush.plane, brush.layer], [
        "kit.stone-path",
        "paint",
        "xz",
        0,
      ]);
      assertEquals(
        await page.locator('[data-editor-action="tool.kitBrush"]').getAttribute("aria-pressed"),
        "true",
      );
      for (const side of ["left", "right", "bottom"]) {
        const collapse = page.getByRole("button", { name: `Collapse ${side} dock` });
        if (await collapse.count() > 0) await collapse.click();
      }
      await runCommand(page, "editor.viewTop");
      const grid = await fittedGrid(page);
      assertEquals(await page.locator("[data-editor-kit-cell]").count(), 1, "hover outline");

      // 2. One stroke paints the 20 x 20 area.
      const corner = { x: grid.origin.cell.x - SIDE / 2, z: grid.origin.cell.z - SIDE / 2 };
      await paintArea(page, grid, corner, SIDE, SIDE);
      assertEquals((await kitBrush(page)).lastCells.length, SIDE * SIDE);
      const [painted, ...others] = await dumpedGrids(page);
      assertEquals(others, []);
      assertEquals(painted.kit, "kit.stone-path");
      assertEquals(painted.cells.length, SIDE * SIDE);
      assertEquals(shapeCounts(painted.cells), { outerCorner: 4, edge: 72, center: 324 });
      const xs = painted.cells.map((cell) => cell.x);
      const zs = painted.cells.map((cell) => cell.z);
      assertEquals([Math.min(...xs), Math.min(...zs)], [corner.x, corner.z]);
      assertEquals((await editorState(page)).history.at(-1), "Paint Kit Pieces");

      // 3. An Alt drag erases the first row; undo restores the 400 cells in one step.
      const rowStart = cellPoint(grid, corner);
      const rowEnd = cellPoint(grid, { x: corner.x + SIDE - 1, z: corner.z });
      await page.keyboard.down("Alt");
      await page.mouse.move(rowStart.x, rowStart.y);
      await page.mouse.down();
      await page.mouse.move(rowEnd.x, rowEnd.y, { steps: SIDE });
      await page.mouse.up();
      await page.keyboard.up("Alt");
      assertEquals((await dumpedGrids(page))[0].cells.length, SIDE * (SIDE - 1));
      const steps = (await editorState(page)).history.length;
      await pressShortcut(page, "Control+KeyZ");
      assertEquals((await editorState(page)).history.length, steps - 1);
      assertEquals((await dumpedGrids(page))[0].cells, painted.cells);
      await pressShortcut(page, "Control+KeyZ");
      assertEquals(await dumpedGrids(page), [], "the first stroke created the grid");

      // 4. Redo; the dump (what Save writes into the Level) holds the cells.
      await pressShortcut(page, "Control+Shift+KeyZ");
      const saved = await dumpedGrids(page);
      assertEquals(saved.map((entry) => entry.uid), [painted.uid]);
      assertEquals(saved[0].cells, painted.cells);
      assert((await editorState(page)).dirty, "the painted Level has unsaved edits");
      assertEquals(consoleErrors, []);
    } finally {
      await browser.close();
    }
  },
});
