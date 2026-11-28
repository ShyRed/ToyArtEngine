/**
 * Shared helpers of the M03 sandbox e2e tests (M03 contract §13.4, §16.3): open a sandbox page in
 * SwiftShader Chromium, capture raw pixels through `__toyart.capturePixels`, render Frames one Tick
 * at a time, and read a few numbers off images. Not a test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import { type Browser, chromium, type Page } from "playwright";
import type { CaptureOptions } from "@toyart/engine"; // also brings the Window.__toyart declaration
import { base64ToBytes, type RgbaImage } from "../../../tools/visual/rgba_image.ts";
import { decodePng } from "../../../tools/visual/png_decode.ts";
import { SWIFTSHADER_FLAGS } from "./browser_flags.ts";
import { baseUrl, waitUntilReady } from "./hello_scenario.ts";

/** Launch Playwright's Chromium with the pinned SwiftShader flags. */
export function launchSwiftShader(): Promise<Browser> {
  return chromium.launch({ args: [...SWIFTSHADER_FLAGS] });
}

/** A sandbox page with its console errors collected. */
export interface SandboxPage {
  readonly page: Page;
  /** Console errors and page errors seen so far. */
  readonly consoleErrors: string[];
}

/** Open `/?<query>` at `width × height`, device scale 1, and wait until `__toyart` is ready. */
export async function openSandbox(
  browser: Browser,
  query: string,
  size: { readonly width: number; readonly height: number },
): Promise<SandboxPage> {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
  // SwiftShader on a CI runner can block the page for longer than the default 30 s while it
  // compiles a Level's shaders.
  page.setDefaultTimeout(120_000);
  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
  await page.goto(`${baseUrl}/?${query}`);
  await waitUntilReady(page, consoleErrors);
  return { page, consoleErrors };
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

/** Wait for `frames` animation frames of the page. */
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

/** Every TAE2013 (recompile guard) entry of `__toyart.errors()` as "TAE2013 <message>". */
export async function guardWarnings(page: Page): Promise<string[]> {
  const entries = await page.evaluate(() =>
    // deno-lint-ignore no-window
    window.__toyart!.errors().map((e) => ({ code: e.code, message: e.message }))
  );
  return entries.filter((e) => e.code === "TAE2013").map((e) => `${e.code} ${e.message}`);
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
