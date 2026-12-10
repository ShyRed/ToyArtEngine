/**
 * The workspace step of `editor.e2e.ts` (EDT-28, M22 contract §7.2, §21.1): with a real pointer,
 * the History tab is dragged from the right dock onto the left dock's tab strip; it is still there
 * after a reload (the Workspace State in `localStorage`); Ctrl+3 switches to the Debug layout and
 * Ctrl+1 back to Level, which kept its own arrangement; "Reset Workspace Layout" puts History back
 * in the right dock. Not a test file.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { Page } from "playwright";
import { EDITOR_ROOT, pressShortcut, runCommand } from "./editor_page.ts";

/** The dragged panel: alone in its group of the Level layout's right dock. */
const DRAGGED_PANEL = "history";
const LAYOUT_SWITCHER = '[data-editor-action="editorWorkspace"]';

/** How many tabs of `panel` the `side` dock shows. */
function tabsIn(page: Page, side: "left" | "right" | "bottom", panel: string): Promise<number> {
  return page.locator(`${EDITOR_ROOT} [data-drop-dock="${side}"] [data-panel-tab="${panel}"]`)
    .count();
}

/** The active Workspace Layout, as the switcher shows it. */
function activeLayout(page: Page): Promise<string> {
  return page.locator(LAYOUT_SWITCHER).inputValue();
}

/** Waits until the switcher shows `layout`. */
async function waitForLayout(page: Page, layout: string): Promise<void> {
  await page.waitForFunction(
    ([selector, wanted]) => document.querySelector<HTMLSelectElement>(selector)?.value === wanted,
    [LAYOUT_SWITCHER, layout] as const,
  );
}

/** Drags the tab of `panel` with the mouse onto the left dock's first tab strip. */
async function dragTabToLeftDock(page: Page, panel: string): Promise<void> {
  const tab = await page.locator(`${EDITOR_ROOT} [data-panel-tab="${panel}"]`).boundingBox();
  const strip = await page.locator(`${EDITOR_ROOT} [data-drop-dock="left"] [data-drop-tabs]`)
    .first().boundingBox();
  if (tab === null || strip === null) throw new Error("the tab or the left tab strip is hidden");
  const from = { x: tab.x + tab.width / 2, y: tab.y + tab.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  // Past the 4 px threshold first, then across to the strip's empty end.
  await page.mouse.move(from.x - 12, from.y + 6, { steps: 3 });
  await page.mouse.move(strip.x + strip.width - 24, strip.y + strip.height / 2, { steps: 12 });
  await page.mouse.up();
}

/**
 * Runs the step. `reopen` reloads the page and opens the editor again (the caller knows its
 * ready wait and console filters).
 */
export async function checkWorkspaceStep(
  page: Page,
  reopen: () => Promise<void>,
): Promise<void> {
  assertEquals(await activeLayout(page), "level");
  assertEquals(await tabsIn(page, "right", DRAGGED_PANEL), 1, "History starts in the right dock");
  await dragTabToLeftDock(page, DRAGGED_PANEL);
  await page.locator(`${EDITOR_ROOT} [data-drop-dock="left"] [data-panel-tab="history"]`)
    .waitFor();
  assertEquals(await tabsIn(page, "right", DRAGGED_PANEL), 0, "the drag moved History");

  await reopen();
  await page.locator(`${EDITOR_ROOT} [data-drop-dock="left"] [data-panel-tab="history"]`)
    .waitFor();
  assertEquals(await activeLayout(page), "level");
  assertEquals(await tabsIn(page, "right", DRAGGED_PANEL), 0, "the moved tab survives a reload");

  await page.locator(`${EDITOR_ROOT} [data-panel-tab="${DRAGGED_PANEL}"]`).focus();
  await pressShortcut(page, "Control+Digit3");
  await waitForLayout(page, "debug");
  assertEquals(await tabsIn(page, "left", DRAGGED_PANEL), 0, "Debug has its own arrangement");
  await pressShortcut(page, "Control+Digit1");
  await waitForLayout(page, "level");
  assertEquals(await tabsIn(page, "left", DRAGGED_PANEL), 1, "Level kept the moved tab");

  await runCommand(page, "editorWorkspaceReset");
  await page.locator(`${EDITOR_ROOT} [data-drop-dock="right"] [data-panel-tab="history"]`)
    .waitFor();
  assertEquals(await tabsIn(page, "left", DRAGGED_PANEL), 0, "reset restores the Level layout");
}
