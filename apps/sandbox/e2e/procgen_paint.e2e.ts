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
 * After the stroke, each undo and the redo, render's own state is checked through
 * `renderInfo().generated` (§11.7): one instanced batch per Kit Piece mesh key with two or more
 * cells (sides mask and variant, as render tiles them), every such cell drawn (Kit Grids never
 * thin), and the single cells in Static Batches; with the grid removed the counts return to the
 * Level's own.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Page } from "playwright";
import { objectSeed } from "@toyart/procgen";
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
  STROKE_STEPS,
} from "./editor_page.ts";

const QUERY = "level=topdownYard&quality=low&renderer=webgl2&automation=1&debug=1";
/**
 * Small enough that SwiftShader renders the editor at about 16 fps (1280 x 800: about 9 fps; every
 * pointer move waits for a Frame), large enough that 20 cells of up to 24 px fit the canvas.
 */
const VIEWPORT = { width: 960, height: 600 } as const;
/** Side of the painted square, cells. */
const SIDE = 20;
/** Screen size of a cell the test paints at (zoomed with the wheel until it fits), px. */
const MIN_CELL_PX = 8;
const MAX_CELL_PX = 24;
/** Cell size the zoom aims at, px (the middle of 8-24 on a log scale). */
const TARGET_CELL_PX = 14;

/** How long render may take to draw a Kit Grid edit, ms. */
const RENDER_TIMEOUT_MS = 60_000;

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
): Promise<{ uid: string; kit: string; seed: number; cells: DumpCell[] }[]> {
  return page.evaluate(() => {
    // deno-lint-ignore no-window
    const dump = window.__toyart!.editor.dump() as {
      entities: readonly {
        id: string;
        kitGrid?: { kit: string; seed?: number; cells: DumpCell[] };
      }[];
    };
    return dump.entities.flatMap((entry) =>
      entry.kitGrid === undefined ? [] : [{
        uid: entry.id,
        kit: entry.kitGrid.kit,
        seed: entry.kitGrid.seed ?? 0,
        cells: entry.kitGrid.cells,
      }]
    );
  });
}

/** Render's counters of generated content this test reads. */
interface GeneratedCounts {
  readonly batches: number;
  readonly instances: number;
  readonly visibleInstances: number;
  readonly staticBatches: number;
}

/**
 * `renderInfo().generated` after `generation.whenIdle()`, with `pendingJobs`; a whenIdle that does
 * not resolve within `timeoutMs` reports the counts as they are (`idle: false`), so a stuck render
 * fails the test with its counts instead of hanging it.
 */
function generatedCounts(
  page: Page,
  timeoutMs = RENDER_TIMEOUT_MS,
): Promise<GeneratedCounts & { readonly idle: boolean; readonly pendingJobs: number }> {
  return page.evaluate(async (timeoutMs) => {
    // deno-lint-ignore no-window
    const t = window.__toyart!;
    const idle = await Promise.race([
      t.generation.whenIdle().then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs)),
    ]);
    const { batches, instances, visibleInstances, staticBatches, pendingJobs } =
      t.renderInfo().generated;
    return { idle, batches, instances, visibleInstances, staticBatches, pendingJobs };
  }, timeoutMs);
}

/**
 * What render draws for an area Kit Grid on top of `level`: the cells grouped by mesh key (sides
 * mask and variant `objectSeed(seed, "x,y,z") % 4`, one Kit Piece and cell size per grid); a group
 * of two or more cells is one instanced batch, a single cell joins a Static Batch.
 */
function expectedKitDraws(
  level: GeneratedCounts,
  cells: readonly DumpCell[],
  seed: number,
): { counts: Omit<GeneratedCounts, "staticBatches">; singles: number } {
  const sides = autoTile(cells, "xz", "area");
  const groups = new Map<string, number>();
  cells.forEach((cell, index) => {
    const variant = (objectSeed(seed, `${cell.x},${cell.y},${cell.z}`) >>> 0) % 4;
    const key = `${sides[index]}|${variant}`;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  });
  const instanced = [...groups.values()].filter((count) => count >= 2);
  const instances = instanced.reduce((sum, count) => sum + count, 0);
  return {
    counts: {
      batches: level.batches + instanced.length,
      instances: level.instances + instances,
      visibleInstances: level.visibleInstances + instances,
    },
    singles: cells.length - instances,
  };
}

/**
 * Waits until render draws `cells` (or, with `null`, nothing beyond `level`); Static Batches
 * rebuild after a debounce, so the counts are polled.
 */
async function assertRendered(
  page: Page,
  level: GeneratedCounts,
  grid: { seed: number; cells: readonly DumpCell[] } | null,
  label: string,
): Promise<void> {
  const expected = grid === null
    ? { counts: { ...level }, singles: 0 }
    : expectedKitDraws(level, grid.cells, grid.seed);
  const matches = (counts: GeneratedCounts & { readonly idle: boolean }) =>
    counts.idle &&
    counts.batches === expected.counts.batches &&
    counts.instances === expected.counts.instances &&
    counts.visibleInstances === expected.counts.visibleInstances &&
    (expected.singles > 0
      ? counts.staticBatches > level.staticBatches
      : counts.staticBatches === level.staticBatches);
  const deadline = Date.now() + RENDER_TIMEOUT_MS;
  let counts = await generatedCounts(page);
  while (!matches(counts) && Date.now() < deadline) {
    await page.waitForTimeout(250);
    counts = await generatedCounts(page, Math.max(1, deadline - Date.now()));
  }
  assert(
    matches(counts),
    `${label}: render draws ${JSON.stringify(counts)}, expected ${
      JSON.stringify(expected.counts)
    } and ${expected.singles} single cells in Static Batches (Level: ${JSON.stringify(level)})`,
  );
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

/** The smaller of a measured grid's cell width and height, px. */
function cellSize(grid: CellGrid): number {
  return Math.min(Math.abs(grid.stepX), Math.abs(grid.stepY));
}

/**
 * Measures the cell grid at the canvas centre, zooming until a cell is 8-24 px wide. One wheel
 * notch scales the view by a fixed ratio: the first notch measures it, then the remaining notches
 * toward {@link TARGET_CELL_PX} are sent without measuring in between (each measurement is dozens
 * of pointer moves, one rendered Frame each).
 */
async function fittedGrid(page: Page): Promise<CellGrid> {
  const canvas = await canvasBox(page);
  const centre = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 };
  const wheel = async (notches: number, zoomOut: boolean) => {
    await page.mouse.move(centre.x, centre.y);
    // Wheel down dollies away (cells shrink), up dollies toward the cursor.
    for (let notch = 0; notch < notches; notch++) await page.mouse.wheel(0, zoomOut ? 120 : -120);
  };
  let grid = await measureCellGrid(page, centre);
  /** Cell size ratio of one zoom-out notch, once measured. */
  let outRatio: number | null = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    const size = cellSize(grid);
    if (size >= MIN_CELL_PX && size <= MAX_CELL_PX) return grid;
    const zoomOut = size > MAX_CELL_PX;
    if (outRatio === null) {
      await wheel(1, zoomOut);
      grid = await measureCellGrid(page, centre);
      const ratio = cellSize(grid) / size;
      if (Math.abs(Math.log(ratio)) < 0.01) {
        throw new Error(`a wheel notch did not zoom (${size} px)`);
      }
      outRatio = zoomOut ? ratio : 1 / ratio;
      continue;
    }
    const ratio = zoomOut ? outRatio : 1 / outRatio;
    const notches = Math.max(1, Math.round(Math.log(TARGET_CELL_PX / size) / Math.log(ratio)));
    await wheel(notches, zoomOut);
    grid = await measureCellGrid(page, centre);
  }
  throw new Error(`could not zoom the top view to ${MIN_CELL_PX}-${MAX_CELL_PX} px per cell`);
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
      const level = await generatedCounts(page);
      assert(level.idle, `the Level's generated content settles: ${JSON.stringify(level)}`);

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
      await assertRendered(page, level, painted, "after the stroke");

      // 3. An Alt drag erases the first row; undo restores the 400 cells in one step.
      const rowStart = cellPoint(grid, corner);
      const rowEnd = cellPoint(grid, { x: corner.x + SIDE - 1, z: corner.z });
      await page.keyboard.down("Alt");
      await page.mouse.move(rowStart.x, rowStart.y);
      await page.mouse.down();
      await page.mouse.move(rowEnd.x, rowEnd.y, { steps: STROKE_STEPS });
      await page.mouse.up();
      await page.keyboard.up("Alt");
      assertEquals((await dumpedGrids(page))[0].cells.length, SIDE * (SIDE - 1));
      const steps = (await editorState(page)).history.length;
      await pressShortcut(page, "Control+KeyZ");
      assertEquals((await editorState(page)).history.length, steps - 1);
      assertEquals((await dumpedGrids(page))[0].cells, painted.cells);
      await assertRendered(page, level, painted, "after undoing the erase");
      await pressShortcut(page, "Control+KeyZ");
      assertEquals(await dumpedGrids(page), [], "the first stroke created the grid");
      await assertRendered(page, level, null, "after undoing the stroke");

      // 4. Redo; the dump (what Save writes into the Level) holds the cells.
      await pressShortcut(page, "Control+Shift+KeyZ");
      const saved = await dumpedGrids(page);
      assertEquals(saved.map((entry) => entry.uid), [painted.uid]);
      assertEquals(saved[0].cells, painted.cells);
      await assertRendered(page, level, saved[0], "after the redo");
      assert((await editorState(page)).dirty, "the painted Level has unsaved edits");
      assertEquals(consoleErrors, []);
    } finally {
      await browser.close();
    }
  },
});
