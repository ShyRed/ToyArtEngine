/**
 * Shared helpers of the M05 UI e2e tests (`ui.e2e.ts`, `ui_devices.e2e.ts`; contract §19.4): open
 * the sandbox automation build on the platformer course with the sandbox UI, press keys for whole
 * Frames, read `__toyart.ui()`, and wait for UI states. Not a test file.
 *
 * @module
 */

import type { Browser, BrowserContext, BrowserContextOptions, Page } from "playwright";
import "@toyart/engine"; // the Window.__toyart declaration
import { baseUrl, waitUntilReady } from "./hello_scenario.ts";
import { renderFrames } from "./sandbox_page.ts";

/** The page every UI step opens (§19.4): resolved `debug` installs the dev keys. */
export const UI_QUERY = "level=platformerCourse&quality=low&renderer=webgl2&automation=1&debug=1";

/** The modal slot, where Screens live (the axe scope of exit 7). */
export const MODAL_SLOT = "[data-toy-slot='modal']";

/** An opened UI page in its own browser context (fresh localStorage). */
export interface UiPage {
  readonly context: BrowserContext;
  readonly page: Page;
  /** Console errors and page errors seen so far. */
  readonly consoleErrors: string[];
  close(): Promise<void>;
}

/** Options of {@link openUiPage}. */
export interface OpenUiPageOptions {
  /** Context options (viewport, isMobile, hasTouch); default 960 × 540. */
  readonly context?: BrowserContextOptions;
  /** Runs after the page exists and before it loads (init scripts, CDP overrides). */
  readonly beforeGoto?: (page: Page, context: BrowserContext) => Promise<void>;
  /** Default {@link UI_QUERY}. */
  readonly query?: string;
}

/** Opens the sandbox in a fresh context and waits until `__toyart` is ready. */
export async function openUiPage(
  browser: Browser,
  options: OpenUiPageOptions = {},
): Promise<UiPage> {
  const context = await browser.newContext({
    viewport: { width: 960, height: 540 },
    deviceScaleFactor: 1,
    ...options.context,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(120_000);
  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
  await options.beforeGoto?.(page, context);
  await page.goto(`${baseUrl}/?${options.query ?? UI_QUERY}`);
  await waitUntilReady(page, consoleErrors);
  return { context, page, consoleErrors, close: () => context.close() };
}

/** Waits `count` animation frames. */
export function frames(page: Page, count: number): Promise<void> {
  return renderFrames(page, count);
}

/**
 * Taps `key` the way a Player does: down and straight up again, then waits four Frames. The input
 * layer counts edges, so the next Frame sees exactly one press even when the key is already up.
 *
 * The key is never held across Frames on purpose: on a slow runner (SwiftShader, a GC pause) whole
 * Frames last long, and a key held for two of them plus the CDP round trips can stay down for
 * 400 ms of real time, which starts the menu hold-to-repeat (M05 contract §11.5) and moves focus a
 * second time.
 */
export async function tap(page: Page, key: string): Promise<void> {
  await page.keyboard.press(key);
  await frames(page, 4);
}

/** `__toyart.ui()`. */
export function uiState(page: Page) {
  // deno-lint-ignore no-window
  return page.evaluate(() => window.__toyart!.ui());
}

/** The String Table key of the focused Overlay element (`ui().focused.key`), or null. */
export async function focusedKey(page: Page): Promise<string | null> {
  return (await uiState(page)).focused?.key ?? null;
}

/** Waits until the Screen Stack equals `names`. */
export async function waitForScreens(page: Page, names: readonly string[]): Promise<void> {
  await page.waitForFunction(
    // deno-lint-ignore no-window
    (expected) => JSON.stringify(window.__toyart!.ui().screens) === JSON.stringify(expected),
    [...names],
  );
}

/** `__toyart.runCommand(line)`. */
export function runCommand(page: Page, line: string) {
  // deno-lint-ignore no-window
  return page.evaluate((text) => window.__toyart!.runCommand(text), line);
}

/** `__toyart.bindings()`. */
export function bindings(page: Page) {
  // deno-lint-ignore no-window
  return page.evaluate(() => window.__toyart!.bindings());
}

/** Reads a `--toy-*` custom property from the Overlay root. */
export function themeVariable(page: Page, name: string): Promise<string> {
  return page.evaluate(
    (variable) =>
      document.querySelector<HTMLElement>("[data-toyart-overlay]")!.style.getPropertyValue(
        variable,
      ).trim(),
    name,
  );
}
