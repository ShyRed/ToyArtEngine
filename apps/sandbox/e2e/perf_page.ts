/**
 * Shared helpers of the M18 e2e tests (M18 contract §17): open a page of a served build with
 * `?automation=1` in its own browser context, wait for readiness (tolerating console errors a
 * Level causes on purpose), read `__toyart.perf()` and `__toyart.state()`, emulate a phone (390 ×
 * 844, touch, device scale 3, 4× CPU throttle through CDP) and throttle the network. Not a test
 * file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import type { Browser, BrowserContext, BrowserContextOptions, Page } from "playwright";
import type { PerfSnapshot } from "@toyart/engine"; // also brings the Window.__toyart declaration

/** Where `serve_and_test.ts` serves the sandbox and the demo. */
export const SANDBOX_URL = Deno.env.get("TOYART_E2E_URL") ?? "http://localhost:4173";
export const DEMO_URL = Deno.env.get("TOYART_E2E_DEMO_URL") ?? "http://localhost:4174";

/**
 * How long a page may take to become ready, ms (SwiftShader compiles every shader on the CPU): a
 * hang guard, not a speed check (ADR 0136). A cold Look Target took up to a minute on a slow
 * runner.
 */
export const PERF_READY_TIMEOUT_MS = 300_000;

/**
 * The default limit of the page's waits on engine signals (`ready`, a load report, a Frame
 * count), ms: a hang guard too. The 2-minute default cut off look-load's reload on a slow runner.
 */
export const PERF_WAIT_TIMEOUT_MS = 300_000;

/** The phone of `mobile.e2e.ts`, `memory.e2e.ts` and `probe:fps --mobile` (§4.4, §17). */
export const PHONE_CONTEXT: BrowserContextOptions = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
};

/** CPU slowdown of the phone emulation. */
export const PHONE_CPU_THROTTLE = 4;

/** An opened page in its own context (or in a shared one: `inContext`). */
export interface AutomationPage {
  readonly context: BrowserContext;
  readonly page: Page;
  /** Console errors and page errors seen so far (the tolerated ones included). */
  readonly consoleErrors: string[];
  /** Closes the page's own context, or only the page when it was opened `inContext`. */
  close(): Promise<void>;
}

/** Options of {@link openAutomationPage}. */
export interface OpenAutomationPageOptions {
  /** Context options; default 960 × 540 at device scale 1. With `inContext` only the viewport. */
  readonly context?: BrowserContextOptions;
  /**
   * Opens the page in this existing context instead of a fresh one: the shared Generation Cache
   * context of `shared_cache_context.ts` (M24 §7.3). `context.viewport` still sizes the page.
   */
  readonly inContext?: BrowserContext;
  /** Runs after the page exists and before it loads (CDP throttling, init scripts). */
  readonly beforeGoto?: (page: Page, context: BrowserContext) => Promise<void>;
  /** Console errors that are expected and do not fail the readiness wait. */
  readonly tolerate?: RegExp;
  /** How long the page may take to become ready, ms; default {@link PERF_READY_TIMEOUT_MS}. */
  readonly readyTimeoutMs?: number;
}

/** Opens `url` in a fresh context (or `inContext`) and waits until `__toyart.state().ready`. */
export async function openAutomationPage(
  browser: Browser,
  url: string,
  options: OpenAutomationPageOptions = {},
): Promise<AutomationPage> {
  const contextOptions: BrowserContextOptions = {
    viewport: { width: 960, height: 540 },
    deviceScaleFactor: 1,
    ...options.context,
  };
  const shared = options.inContext;
  const context = shared ?? await browser.newContext(contextOptions);
  const page = await context.newPage();
  if (shared !== undefined && contextOptions.viewport) {
    await page.setViewportSize(contextOptions.viewport);
  }
  const close = () => shared === undefined ? context.close() : page.close();
  page.setDefaultTimeout(PERF_WAIT_TIMEOUT_MS);
  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
  await options.beforeGoto?.(page, context);
  await page.goto(url);
  try {
    // deno-lint-ignore no-window
    await page.waitForFunction(() => window.__toyart?.state().ready === true, undefined, {
      timeout: options.readyTimeoutMs ?? PERF_READY_TIMEOUT_MS,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    await close();
    throw new Error(`${url} did not become ready: ${reason}\n${consoleErrors.join("\n")}`);
  }
  return { context, page, consoleErrors, close };
}

/** Console errors that `tolerate` does not match. */
export function unexpectedErrors(errors: readonly string[], tolerate?: RegExp): string[] {
  return errors.filter((text) => tolerate === undefined || !tolerate.test(text));
}

/** `__toyart.perf()` (awaited: the member may load its code lazily). */
export function perf(page: Page): Promise<PerfSnapshot> {
  // deno-lint-ignore no-window
  return page.evaluate(async () => await window.__toyart!.perf());
}

/** `__toyart.state()`. */
export function automationState(page: Page) {
  // deno-lint-ignore no-window
  return page.evaluate(() => window.__toyart!.state());
}

/** Waits until `frames` more Frames were drawn (by `state().frame`). */
export async function waitFrames(page: Page, frames: number): Promise<void> {
  const start = (await automationState(page)).frame;
  await page.waitForFunction(
    // deno-lint-ignore no-window
    (target) => window.__toyart!.state().frame >= target,
    start + frames,
  );
}

/** Slows the page's CPU `rate` times (Chromium only, CDP). */
export async function throttleCpu(page: Page, context: BrowserContext, rate: number) {
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate });
}

/** Network conditions of `load_budget.e2e.ts` (§17): cache off, down/up Mbit/s, latency ms. */
export async function throttleNetwork(
  page: Page,
  context: BrowserContext,
  conditions: { readonly downMbit: number; readonly upMbit: number; readonly latencyMs: number },
): Promise<void> {
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: conditions.latencyMs,
    downloadThroughput: (conditions.downMbit * 1_000_000) / 8,
    uploadThroughput: (conditions.upMbit * 1_000_000) / 8,
  });
}

/** Sleeps `ms` of real time. */
export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
