/**
 * Helpers of the editor e2e tests (M08 §21.3, §21.4): open the editor with F1, press editor
 * shortcuts, drag gizmo handles, box-select on the canvas and read `__toyart.editor.state()`. They
 * target only the editor's stable DOM attributes (`data-toyart-editor`, `data-editor-*`) and test
 * hooks, never class names. Not a test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import type { Page } from "playwright";
import type { EditorTestState, KitBrushTestState } from "@toyart/engine"; // also brings the Window.__toyart declaration

/** The editor root (one element, M08 §21.4). */
export const EDITOR_ROOT = "[data-toyart-editor]";

/**
 * How long entering Edit Mode may take (the editor chunk loads on the first F1), ms: a hang guard,
 * not a speed check (ADR 0136).
 */
const OPEN_TIMEOUT_MS = 180_000;

/** `__toyart.editor.state()`. */
export function editorState(page: Page): Promise<EditorTestState> {
  // deno-lint-ignore no-window
  return page.evaluate(() => window.__toyart!.editor.state());
}

/** `__toyart.state().editor` (available, mode, loaded). */
export function editorSummary(
  page: Page,
): Promise<{ available: boolean; mode: "play" | "edit"; loaded: boolean }> {
  // deno-lint-ignore no-window
  return page.evaluate(() => window.__toyart!.state().editor);
}

/** Waits until the editor reports `mode` (and, for "edit", the root is mounted). */
export async function waitForMode(page: Page, mode: "play" | "edit"): Promise<void> {
  await page.waitForFunction(
    // deno-lint-ignore no-window
    (wanted) => window.__toyart?.state().editor.mode === wanted,
    mode,
    { timeout: OPEN_TIMEOUT_MS },
  );
  if (mode === "edit") await page.locator(EDITOR_ROOT).waitFor({ timeout: OPEN_TIMEOUT_MS });
}

/** Presses F1 with the canvas focused and waits for Edit Mode. */
export async function openEditor(page: Page): Promise<void> {
  await page.locator("canvas").first().focus().catch(() => {});
  await page.keyboard.press("F1");
  await waitForMode(page, "edit");
}

/**
 * Presses an editor binding string (`"Control+KeyS"`, `"KeyW"`, M08 §16.1) on the page: Playwright
 * accepts the same `Control+`, `Alt+`, `Shift+`, `Meta+` prefixes and `code` names.
 */
export async function pressShortcut(page: Page, binding: string): Promise<void> {
  await page.keyboard.press(binding);
}

/** Runs a palette command by id through the test hooks (`editor.save`, `editor.undo`, ...). */
export async function runCommand(page: Page, commandId: string): Promise<void> {
  // deno-lint-ignore no-window
  await page.evaluate((id) => window.__toyart!.editor.run(id), commandId);
}

/** Replaces the Selection through the test hooks. */
export async function select(page: Page, uids: readonly string[]): Promise<void> {
  // deno-lint-ignore no-window
  await page.evaluate((ids) => window.__toyart!.editor.select(ids), [...uids]);
}

/** The centre of an element in page coordinates. */
async function centerOf(page: Page, selector: string): Promise<{ x: number; y: number }> {
  const box = await page.locator(selector).first().boundingBox();
  if (box === null) throw new Error(`${selector} is not visible`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * Drags the gizmo handle `handle` (`move-x`, `move-plane`, ...) by `dx`, `dy` CSS px in `steps`
 * pointer moves: one gesture, so one undo step (EDT-04).
 */
export async function dragGizmo(
  page: Page,
  handle: string,
  dx: number,
  dy: number,
  steps = 30,
): Promise<void> {
  const start = await centerOf(page, `[data-editor-gizmo="${handle}"]`);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + dx, start.y + dy, { steps });
  await page.mouse.up();
}

/** The canvas rectangle in page coordinates. */
export async function canvasBox(
  page: Page,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await page.locator("canvas").first().boundingBox();
  if (box === null) throw new Error("the canvas is not visible");
  return box;
}

/**
 * Drags a selection rectangle on the canvas from `from` to `to` (canvas CSS px) with the Select
 * tool (`editorToolSelect`, KeyQ).
 */
export async function boxSelect(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<void> {
  const canvas = await canvasBox(page);
  await pressShortcut(page, "KeyQ");
  await page.mouse.move(canvas.x + from.x, canvas.y + from.y);
  await page.mouse.down();
  await page.mouse.move(canvas.x + to.x, canvas.y + to.y, { steps: 10 });
  await page.mouse.up();
}

/**
 * What a box selection over `rect` (canvas CSS px) met, as JSON for a failure message: the
 * editor's mode, tool and Selection, the focused element (keys typed into a text field are not
 * shortcuts), the element under each corner and the centre (a dock over the canvas takes the
 * press), the canvas size and the current screen rectangles of `uids`.
 */
export async function describeBoxSelect(
  page: Page,
  rect: { from: { x: number; y: number }; to: { x: number; y: number } },
  uids: readonly string[],
): Promise<string> {
  const canvas = await canvasBox(page);
  const report = await page.evaluate(([box, ids, origin]) => {
    // deno-lint-ignore no-window
    const toyart = window.__toyart!;
    const describe = (element: Element | null) => {
      if (element === null) return null;
      const data = [...element.attributes]
        .filter((attribute) => attribute.name.startsWith("data-"))
        .map((attribute) => `${attribute.name}=${attribute.value}`);
      return `${element.tagName.toLowerCase()}${data.length > 0 ? `[${data.join(",")}]` : ""}`;
    };
    const at = (x: number, y: number) =>
      describe(document.elementFromPoint(origin.x + x, origin.y + y));
    const state = toyart.editor.state();
    return {
      mode: state.mode,
      tool: state.tool,
      selection: state.selection,
      focused: describe(document.activeElement),
      from: at(box.from.x, box.from.y),
      to: at(box.to.x, box.to.y),
      centre: at((box.from.x + box.to.x) / 2, (box.from.y + box.to.y) / 2),
      canvas: { width: origin.width, height: origin.height },
      rects: (ids as string[]).map((uid) => {
        const entity = toyart.inspect(uid) as { id: number } | null;
        return entity === null ? null : toyart.screenRect(entity.id, {
          width: Math.round(origin.width),
          height: Math.round(origin.height),
        });
      }),
    };
  }, [rect, [...uids], canvas] as const);
  return JSON.stringify({ rect, ...report });
}

/**
 * The canvas-space rectangle that encloses the Entities with these Stable IDs (from
 * `__toyart.screenRect`), grown by `margin` CSS px.
 */
export async function enclosingRect(
  page: Page,
  uids: readonly string[],
  margin = 8,
): Promise<{ from: { x: number; y: number }; to: { x: number; y: number } }> {
  const canvas = await canvasBox(page);
  const rects = await page.evaluate(([ids, width, height]) =>
    (ids as string[]).map((uid) => {
      // deno-lint-ignore no-window
      const toyart = window.__toyart!;
      const entity = toyart.inspect(uid) as { id: number } | null;
      return entity === null ? null : toyart.screenRect(entity.id, {
        width: width as number,
        height: height as number,
      });
    }), [uids, Math.round(canvas.width), Math.round(canvas.height)] as const);
  if (rects.some((rect) => rect === null)) throw new Error(`no screen rect for ${uids.join(", ")}`);
  const xs = rects.flatMap((rect) => [rect!.x, rect!.x + rect!.width]);
  const ys = rects.flatMap((rect) => [rect!.y, rect!.y + rect!.height]);
  return {
    from: { x: Math.max(1, Math.min(...xs) - margin), y: Math.max(1, Math.min(...ys) - margin) },
    to: {
      x: Math.min(canvas.width - 1, Math.max(...xs) + margin),
      y: Math.min(canvas.height - 1, Math.max(...ys) + margin),
    },
  };
}

/** `transform.position` of the Entity with this Stable ID, or null when it is not alive. */
export function positionOf(
  page: Page,
  uid: string,
): Promise<{ x: number; y: number; z: number } | null> {
  return page.evaluate((id) => {
    // deno-lint-ignore no-window
    const entity = window.__toyart!.inspect(id) as
      | { transform?: { position?: { x: number; y: number; z: number } } }
      | null;
    return entity?.transform?.position ?? null;
  }, uid);
}

/** The Edit State's dump through the test hooks, as JSON text (for equality checks). */
export function editDump(page: Page): Promise<string> {
  // deno-lint-ignore no-window
  return page.evaluate(() => JSON.stringify(window.__toyart!.editor.dump()));
}

/** Number of field rows the inspector shows for `component`. */
export function inspectorRows(page: Page, component: string): Promise<number> {
  return page.locator(`[data-editor-component="${component}"] [data-editor-field]`).count();
}

/**
 * Frames the Selection (`editorFocus`, KeyF) and waits two animation frames, so render draws the
 * new view before a test reads screen positions or drags a gizmo.
 */
export async function frameSelection(page: Page): Promise<void> {
  await pressShortcut(page, "KeyF");
  await page.evaluate(() =>
    new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    )
  );
}

/** A Kit Grid cell key. */
export interface CellKey {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** `__toyart.editor.kitBrush()` (M11 §13.1). */
export function kitBrush(page: Page): Promise<KitBrushTestState> {
  // deno-lint-ignore no-window
  return page.evaluate(() => window.__toyart!.editor.kitBrush());
}

/** The cell the Kit brush hovers with the pointer at page point (x, y), or null. */
export async function hoverCellAt(page: Page, x: number, y: number): Promise<CellKey | null> {
  await page.mouse.move(x, y);
  return (await kitBrush(page)).hover;
}

/** The screen layout of the brush's cells in an orthographic top view (page coordinates). */
export interface CellGrid {
  /** A cell and the page point at its centre. */
  readonly origin: { readonly cell: CellKey; readonly x: number; readonly y: number };
  /** Page px per cell along screen x (sign: + when cell x grows to the right). */
  readonly stepX: number;
  /** Page px per cell along screen y (sign: + when cell z grows downwards). */
  readonly stepY: number;
}

/**
 * Measures the cell under page point `start` and the cell size on screen by moving the pointer
 * pixel by pixel until the hovered cell changes on each side, along both screen axes.
 */
export async function measureCellGrid(
  page: Page,
  start: { x: number; y: number },
  limit = 200,
): Promise<CellGrid> {
  const cell = await hoverCellAt(page, start.x, start.y);
  if (cell === null) throw new Error("no cell under the canvas centre");
  const same = (other: CellKey | null) =>
    other !== null && other.x === cell.x && other.y === cell.y && other.z === cell.z;
  /** The last pixel offset along (dx, dy) still in the start cell, and the cell after it. */
  const edge = async (dx: number, dy: number) => {
    const probe = (offset: number) =>
      hoverCellAt(page, start.x + dx * offset, start.y + dy * offset);
    // Double the offset until the cell changes, then bisect: few pointer moves per edge.
    let inside = 0;
    let outside = 1;
    let next = await probe(outside);
    while (same(next)) {
      inside = outside;
      outside *= 2;
      if (outside > limit) throw new Error(`the cell did not change within ${limit} px`);
      next = await probe(outside);
    }
    while (outside - inside > 1) {
      const middle = Math.floor((inside + outside) / 2);
      const cellAtMiddle = await probe(middle);
      if (same(cellAtMiddle)) inside = middle;
      else [outside, next] = [middle, cellAtMiddle];
    }
    return { offset: inside, next };
  };
  const right = await edge(1, 0);
  const left = await edge(-1, 0);
  const down = await edge(0, 1);
  const up = await edge(0, -1);
  const width = right.offset + left.offset + 1;
  const height = down.offset + up.offset + 1;
  if (right.next?.z !== cell.z || down.next?.x !== cell.x) {
    throw new Error("the top view does not map screen x to cell x and screen y to cell z");
  }
  const signX = right.next.x > cell.x ? 1 : -1;
  const signY = down.next.z > cell.z ? 1 : -1;
  return {
    origin: {
      cell,
      x: start.x + (right.offset - left.offset) / 2,
      y: start.y + (down.offset - up.offset) / 2,
    },
    stepX: signX * width,
    stepY: signY * height,
  };
}

/** The page point at the centre of `cell` in a top view measured by {@link measureCellGrid}. */
export function cellPoint(
  grid: CellGrid,
  cell: { x: number; z: number },
): { x: number; y: number } {
  return {
    x: grid.origin.x + (cell.x - grid.origin.cell.x) * grid.stepX,
    y: grid.origin.y + (cell.z - grid.origin.cell.z) * grid.stepY,
  };
}

/**
 * Pointer moves per row of {@link paintArea}: the Kit brush fills the cells between two samples
 * (Bresenham), so a row needs few, and every move waits for a rendered Frame.
 */
export const STROKE_STEPS = 3;

/**
 * Paints the `width` x `depth` rectangle of cells starting at `corner` with one real pointer drag
 * (one stroke): along each row in {@link STROKE_STEPS} moves, then one cell down, back along the
 * next row.
 */
export async function paintArea(
  page: Page,
  grid: CellGrid,
  corner: { x: number; z: number },
  width: number,
  depth: number,
): Promise<void> {
  const at = (x: number, z: number) => cellPoint(grid, { x: corner.x + x, z: corner.z + z });
  const first = at(0, 0);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (let row = 0; row < depth; row++) {
    const forward = row % 2 === 0;
    const end = at(forward ? width - 1 : 0, row);
    await page.mouse.move(end.x, end.y, { steps: STROKE_STEPS });
    if (row + 1 < depth) {
      const below = at(forward ? width - 1 : 0, row + 1);
      await page.mouse.move(below.x, below.y);
    }
  }
  await page.mouse.up();
}
