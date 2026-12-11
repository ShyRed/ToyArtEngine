/**
 * Shared helpers of the M03 sandbox e2e tests (M03 contract §13.4, §16.3): open a sandbox page in
 * SwiftShader Chromium, capture raw pixels through `__toyart.capturePixels`, render Frames one Tick
 * at a time, and read a few numbers off images. Not a test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import { type Browser, type BrowserContext, chromium, type Page } from "playwright";
import type { CaptureOptions } from "@toyart/engine"; // also brings the Window.__toyart declaration
import { base64ToBytes, type RgbaImage } from "../../../tools/visual/rgba_image.ts";
import { decodePng } from "../../../tools/visual/png_decode.ts";
import { SWIFTSHADER_FLAGS } from "./browser_flags.ts";
import { baseUrl, READY_TIMEOUT_MS, waitUntilReady } from "./hello_scenario.ts";

/** Launch Playwright's Chromium with the pinned SwiftShader flags. */
export function launchSwiftShader(): Promise<Browser> {
  return chromium.launch({ args: [...SWIFTSHADER_FLAGS] });
}

/**
 * The browser of a DOM-level spec (fonts, focus, the editor): headed on the real GPU of an installed browser
 * channel when `TOYART_E2E_CHANNEL` names one (a local sanity run, for example `msedge`), else
 * SwiftShader Chromium as in CI.
 */
export function launchDomBrowser(): Promise<Browser> {
  const channel = Deno.env.get("TOYART_E2E_CHANNEL");
  if (channel === undefined || channel === "") return launchSwiftShader();
  return chromium.launch({ channel, headless: false });
}

/** A sandbox page with its console errors collected. */
export interface SandboxPage {
  readonly page: Page;
  /** Console errors and page errors seen so far. */
  readonly consoleErrors: string[];
}

/** Options of {@link openSandbox}. */
export interface OpenSandboxOptions {
  /** How long the page may take to become ready, ms (default: the hello scenario's 60 s). */
  readonly readyTimeoutMs?: number;
  /** Runs on the new page before it navigates (device emulation the first layout must see). */
  readonly beforeLoad?: (page: Page) => Promise<void>;
}

/**
 * Open `/?<query>` at `width × height` and wait until `__toyart` is ready. Given a `Browser`, the
 * page gets its own fresh context at device scale 1; given a `BrowserContext`, the page shares that
 * context's storage (the IndexedDB Generation Cache stays warm between pages) and the context's
 * device scale.
 */
export async function openSandbox(
  target: Browser | BrowserContext,
  query: string,
  size: { readonly width: number; readonly height: number },
  options: OpenSandboxOptions = {},
): Promise<SandboxPage> {
  const page = isBrowser(target)
    ? await target.newPage({ viewport: size, deviceScaleFactor: 1 })
    : await target.newPage();
  if (!isBrowser(target)) await page.setViewportSize(size);
  const readyTimeoutMs = options.readyTimeoutMs ?? READY_TIMEOUT_MS;
  // SwiftShader on a CI runner can block the page for longer than the default 30 s while it
  // compiles a Level's shaders.
  page.setDefaultTimeout(Math.max(120_000, readyTimeoutMs));
  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
  await options.beforeLoad?.(page);
  await page.goto(`${baseUrl}/?${query}`);
  await waitUntilReady(page, consoleErrors, readyTimeoutMs);
  return { page, consoleErrors };
}

function isBrowser(target: Browser | BrowserContext): target is Browser {
  return "newContext" in target;
}

/** `__toyart.capturePixels(options)` as an image. */
export async function capturePixels(page: Page, options: CaptureOptions): Promise<RgbaImage> {
  const raw = await page.evaluate(
    // deno-lint-ignore no-window
    (o) => window.__toyart!.capturePixels(o),
    options,
  );
  return { width: raw.width, height: raw.height, rgba: base64ToBytes(raw.rgba) };
}

/** Render `frames` Frames, each after exactly one `step(1)` (§15.9): every in-between state is drawn. */
export async function stepAndRender(page: Page, frames: number): Promise<void> {
  for (let i = 0; i < frames; i++) {
    await page.evaluate(() => {
      // deno-lint-ignore no-window
      window.__toyart!.step(1);
      return new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    });
  }
}

/**
 * Wait for `frames` animation frames of the page. Not every animation frame works a Frame: the
 * Frame Rate Cap skips some (at most 30 fps while paused, M18 §7), so a step that needs N Frames
 * to have run waits with `waitFrames` (`perf_page.ts`, by `state().frame`).
 */
export async function renderFrames(page: Page, frames: number): Promise<void> {
  await page.evaluate((count) =>
    new Promise<void>((resolve) => {
      let left = count;
      const next = () => (--left <= 0 ? resolve() : requestAnimationFrame(next));
      requestAnimationFrame(next);
    }), frames);
}

/** The `renderInfo()` numbers the zero-recompile checks compare. */
export interface RecompileCounters {
  readonly programs: number;
  readonly nodeBuilds: number;
  readonly pipelinesCreated: number;
}

/** `__toyart.renderInfo()` counters. */
export function recompileCounters(page: Page): Promise<RecompileCounters> {
  return page.evaluate(() => {
    // deno-lint-ignore no-window
    const info = window.__toyart!.renderInfo();
    return {
      programs: info.programs,
      nodeBuilds: info.nodeBuilds,
      pipelinesCreated: info.pipelinesCreated,
    };
  });
}

/** Codes of every warn/error `__toyart.errors()` entry. */
export function loggedCodes(page: Page): Promise<string[]> {
  // deno-lint-ignore no-window
  return page.evaluate(() => window.__toyart!.errors().map((e) => e.code));
}

/**
 * Every `__toyart.errors()` entry with one of `codes` as "<code> <message>"; by default TAE2013
 * (recompile guard).
 */
export async function guardWarnings(
  page: Page,
  codes: readonly string[] = ["TAE2013"],
): Promise<string[]> {
  const entries = await page.evaluate(() =>
    // deno-lint-ignore no-window
    window.__toyart!.errors().map((e) => ({ code: e.code, message: e.message }))
  );
  return entries.filter((e) => codes.includes(e.code)).map((e) => `${e.code} ${e.message}`);
}

/** Number of distinct RGB colors (blank captures have very few). */
export function distinctColors(image: RgbaImage): number {
  const seen = new Set<number>();
  for (let i = 0; i < image.rgba.length; i += 4) {
    seen.add((image.rgba[i] << 16) | (image.rgba[i + 1] << 8) | image.rgba[i + 2]);
  }
  return seen.size;
}

/** A Playwright screenshot of `selector` (a canvas) as an image. */
export async function screenshotImage(page: Page, selector: string): Promise<RgbaImage> {
  const png = await page.locator(selector).first().screenshot({ type: "png" });
  return await decodePng(new Uint8Array(png));
}
