/**
 * Shared browser helpers of the M21 e2e tests (M21 contract §17, §18, §20.1): launch the browser of
 * the run (SwiftShader WebGL2 in CI, headed real-GPU WebGPU with `TOYART_E2E_WEBGPU=1`), open a
 * sandbox Level at a Quality with frozen render time (warm checks in the shard's shared Generation
 * Cache context, M24 §7.3) and wait until it settles (M24 §3.5), and read
 * the logged codes that fail a render check. The pure rules live in `look_checks.ts`. Not a test
 * file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import { type Browser, type BrowserContext, chromium, type Page } from "playwright";
import type {} from "@toyart/engine"; // the Window.__toyart declaration
import { SWIFTSHADER_FLAGS } from "./browser_flags.ts";
import { settlePage } from "./settle_page.ts";
import { sharedCacheContext } from "./shared_cache_context.ts";
import { webgl2Forced } from "./e2e_browser.ts";
import {
  failingEntries,
  LOOK_READY_TIMEOUT_MS,
  lookQuery,
  type LookQueryOptions,
} from "./look_checks.ts";
import { type AutomationPage, openAutomationPage, SANDBOX_URL } from "./perf_page.ts";

/** `TOYART_E2E_WEBGPU=1`: the recorded real-GPU WebGPU variant of an M21 spec. */
export function webgpuRun(): boolean {
  return Deno.env.get("TOYART_E2E_WEBGPU") === "1";
}

/** The backend this run asks for: `webgpu` only in the WebGPU variant (never when WebGL2 is forced). */
export function runBackend(): "webgpu" | "webgl2" {
  return webgpuRun() && !webgl2Forced() ? "webgpu" : "webgl2";
}

/** Launches SwiftShader Chromium, or headed Chrome on a real GPU for the WebGPU variant. */
export function launchLookBrowser(): Promise<Browser> {
  if (runBackend() === "webgpu") {
    return chromium.launch({
      channel: Deno.env.get("TOYART_E2E_CHANNEL") ?? "chrome",
      headless: false,
      args: ["--enable-unsafe-webgpu"],
    });
  }
  return chromium.launch({ args: [...SWIFTSHADER_FLAGS] });
}

/** The sandbox page URL of a Level at a Quality on this run's backend. */
export function lookUrl(level: string, quality: string, options: LookQueryOptions = {}): string {
  return `${SANDBOX_URL}/?${lookQuery(level, quality, runBackend(), options)}`;
}

export { LOOK_READY_TIMEOUT_MS };

/**
 * The canvas of a render check page on SwiftShader: captures render into a target of their own
 * size, so a small canvas changes no captured pixel and only makes the page's own Frames (the
 * Level and Quality switch warm-ups, `waitFrames`, scripted play) cheap, as in `visual.e2e.ts`.
 */
export const SOFTWARE_CHECK_VIEWPORT = { width: 160, height: 90 } as const;

/**
 * The viewport of a render check page: {@link SOFTWARE_CHECK_VIEWPORT} on WebGL2 (SwiftShader in
 * CI), the default 960 × 540 in the recorded real-GPU WebGPU variant (its Frame times count).
 */
export function checkViewport(): { readonly width: number; readonly height: number } | undefined {
  return runBackend() === "webgl2" ? SOFTWARE_CHECK_VIEWPORT : undefined;
}

/**
 * Opens a Level page in a fresh context and waits until it is ready and settled
 * ({@link settleLookPage}). `viewport` sizes the page (default 960 × 540).
 */
export function openLookPage(
  browser: Browser,
  level: string,
  quality: string,
  options: LookQueryOptions = {},
  viewport?: { readonly width: number; readonly height: number },
): Promise<AutomationPage> {
  return openLook(browser, level, quality, options, viewport, undefined);
}

/**
 * {@link openLookPage} in the shard's shared Generation Cache context (M24 §7.3, ADR 0132): for
 * warm checks only, as a Level and Quality opened before in the same process opens warm. Closing
 * the page leaves the context open.
 */
export async function openWarmLookPage(
  browser: Browser,
  level: string,
  quality: string,
  options: LookQueryOptions = {},
  viewport?: { readonly width: number; readonly height: number },
): Promise<AutomationPage> {
  const context = await sharedCacheContext(browser);
  return openLook(browser, level, quality, options, viewport, context);
}

async function openLook(
  browser: Browser,
  level: string,
  quality: string,
  options: LookQueryOptions,
  viewport: { readonly width: number; readonly height: number } | undefined,
  inContext: BrowserContext | undefined,
): Promise<AutomationPage> {
  const opened = await openAutomationPage(browser, lookUrl(level, quality, options), {
    readyTimeoutMs: LOOK_READY_TIMEOUT_MS,
    ...(viewport === undefined ? {} : { context: { viewport, deviceScaleFactor: 1 } }),
    ...(inContext === undefined ? {} : { inContext }),
  });
  opened.page.setDefaultTimeout(LOOK_READY_TIMEOUT_MS);
  await settleLookPage(opened.page);
  return opened;
}

/**
 * `__toyart.settle()` with the Look Target ready limit (a cold open at `high` takes minutes in
 * SwiftShader); fails with TAE9051 naming the pending Work Queues (M24 §3.5).
 */
export async function settleLookPage(page: Page): Promise<void> {
  await settlePage(page, { timeoutMs: LOOK_READY_TIMEOUT_MS });
}

/** The `__toyart.errors()` entries that fail an M21 render check ({@link failingEntries}). */
export async function failingLogged(page: Page): Promise<string[]> {
  const entries = await page.evaluate(() =>
    // deno-lint-ignore no-window
    window.__toyart!.errors().map((e) => ({ code: e.code, level: e.level, message: e.message }))
  );
  return failingEntries(entries);
}

/** `__toyart.perf().stats` pipeline counters (M21 §9.2). */
export async function pipelineCounters(
  page: Page,
): Promise<{ readonly pipelines: number; readonly pipelinesSinceWarmUp: number }> {
  const stats = await page.evaluate(async () => {
    // deno-lint-ignore no-window
    const snapshot = await window.__toyart!.perf();
    return {
      pipelines: snapshot.stats.pipelines,
      pipelinesSinceWarmUp: snapshot.stats.pipelinesSinceWarmUp,
    };
  });
  return stats;
}
