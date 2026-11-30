/**
 * Helpers of the editor e2e tests (M08 §21.3, §21.4): open the editor with F1, press editor
 * shortcuts, drag gizmo handles, box-select on the canvas and read `__toyart.editor.state()`. They
 * target only the editor's stable DOM attributes (`data-toyart-editor`, `data-editor-*`) and test
 * hooks, never class names. Not a test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import type { Page } from "playwright";
import type { EditorTestState } from "@toyart/engine"; // also brings the Window.__toyart declaration

/** The editor root (one element, M08 §21.4). */
export const EDITOR_ROOT = "[data-toyart-editor]";

/** How long entering Edit Mode may take (the editor chunk loads on the first F1). */
const OPEN_TIMEOUT_MS = 60_000;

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
