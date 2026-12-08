/**
 * The browser session of a soak (`--browser desktop|mobile`, M18 contract §16.3): one headless
 * Chromium page (`--enable-precise-memory-info`, SwiftShader WebGL2) opens the sandbox Open World
 * through the server as a tab-scoped guest, joins the bots' Room and walks its Player Character
 * in a loop with the keyboard. Every 10 s it reads `performance.memory.usedJSHeapSize`;
 * {@link BrowserSession.collect} reads it right after a full collection (CDP
 * `HeapProfiler.collectGarbage`), the live heap the growth check compares, optionally once the
 * page's Open World has settled (`__toyart.openWorld.whenSettled`); console errors are
 * collected. Mobile: 390 × 844, touch, device scale 3, a 4× CPU throttle, `low`.
 *
 * @module
 */

import { type Browser, chromium, type Page } from "playwright";
import type { BrowserHeapSample, BrowserSessionResult, LiveHeap } from "./soak_report.ts";

/** Chromium flags: deterministic WebGL2 on SwiftShader plus precise heap sizes. */
export const SOAK_BROWSER_FLAGS: readonly string[] = [
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--enable-precise-memory-info",
];

/** The heap budgets of the device classes, MB (`limits.memory`). */
export interface HeapBudgets {
  readonly desktopHeapMb: number;
  readonly mobileHeapMb: number;
}

/** Options of {@link startBrowserSession}. */
export interface BrowserSessionOptions {
  readonly origin: string;
  readonly level: string;
  readonly device: "desktop" | "mobile";
  readonly budgets: HeapBudgets;
  /** Seconds since the soak started (the sample times). */
  readonly elapsedS: () => number;
  /** Sampling interval, ms. Default 10 000. */
  readonly intervalMs?: number;
}

/** A running browser session. */
export interface BrowserSession {
  /**
   * Measures the live JS heap (a full collection first) and keeps it for the result. With
   * `settledWithinMs`, first waits up to that long for the page's Open World to settle; `settled`
   * says whether it did (true when the page has no Open World).
   */
  collect(
    options?: { readonly settledWithinMs?: number },
  ): Promise<LiveHeap & { readonly settled: boolean }>;
  /** Stops walking and sampling, closes the browser and returns what it measured. */
  stop(): Promise<BrowserSessionResult>;
}

/** The sandbox page URL of the session (WebGL2 on SwiftShader; `low` on mobile). */
export function sessionUrl(origin: string, level: string, device: "desktop" | "mobile"): string {
  const quality = device === "mobile" ? "low" : "medium";
  return `${origin}/?level=${
    encodeURIComponent(level)
  }&quality=${quality}&renderer=webgl2#tab-guest`;
}

/** Launches Chromium, opens the page, waits for the Room and starts walking and sampling. */
export async function startBrowserSession(options: BrowserSessionOptions): Promise<BrowserSession> {
  const browser = await chromium.launch({ args: [...SOAK_BROWSER_FLAGS] });
  try {
    const page = await openPage(browser, options);
    const cdp = await page.context().newCDPSession(page);
    const consoleErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
    await page.goto(sessionUrl(options.origin, options.level, options.device));
    await page.waitForFunction(
      () => {
        const toyart = (globalThis as {
          __toyart?: { room?: { state(): { status: string; roomId: string | null } } };
        })
          .__toyart;
        const state = toyart?.room?.state();
        return state?.status === "connected" && state.roomId !== null;
      },
      undefined,
      { timeout: 180_000 },
    );
    const samples: BrowserHeapSample[] = [];
    const liveHeap: LiveHeap[] = [];
    const usedHeap = () =>
      page.evaluate(() =>
        (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
          ?.usedJSHeapSize ?? -1
      ).catch(() => -1);
    const sample = async () => {
      const used = await usedHeap();
      if (used >= 0) samples.push({ atS: options.elapsedS(), usedJSHeapSize: used });
    };
    await sample();
    const timer = setInterval(() => void sample(), options.intervalMs ?? 10_000);
    const walking = walkInLoop(page);
    return {
      async collect(collectOptions = {}) {
        const settled = collectOptions.settledWithinMs === undefined ? true : await page.evaluate(
          (timeoutMs) => {
            const openWorld = (globalThis as {
              __toyart?: { openWorld?: { whenSettled(o: { timeoutMs: number }): Promise<void> } };
            }).__toyart?.openWorld;
            return openWorld === undefined
              ? true
              : openWorld.whenSettled({ timeoutMs }).then(() => true, () => false);
          },
          collectOptions.settledWithinMs,
        );
        await cdp.send("HeapProfiler.collectGarbage");
        const live = { atS: options.elapsedS(), bytes: await usedHeap() };
        if (live.bytes < 0) throw new Error("the page reported no heap size");
        liveHeap.push(live);
        return { ...live, settled };
      },
      async stop() {
        clearInterval(timer);
        walking.stop();
        await walking.done;
        await sample();
        await browser.close();
        return {
          device: options.device,
          heapBudgetMb: options.device === "mobile"
            ? options.budgets.mobileHeapMb
            : options.budgets.desktopHeapMb,
          samples,
          liveHeap,
          consoleErrors: consoleErrors.filter((text) => !/Failed to load resource/.test(text)),
        };
      },
    };
  } catch (error) {
    await browser.close().catch(() => {});
    throw error;
  }
}

async function openPage(browser: Browser, options: BrowserSessionOptions): Promise<Page> {
  if (options.device === "desktop") {
    const context = await browser.newContext({
      viewport: { width: 960, height: 540 },
      deviceScaleFactor: 1,
    });
    return await context.newPage();
  }
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  return page;
}

/** Walks a square with the keyboard (forward, turn right) until stopped. */
function walkInLoop(page: Page): { stop(): void; done: Promise<void> } {
  let running = true;
  const keys = ["KeyW", "KeyD", "KeyS", "KeyA"];
  const done = (async () => {
    for (let leg = 0; running; leg++) {
      const key = keys[leg % keys.length];
      try {
        await page.keyboard.down(key);
        await new Promise((resolve) => setTimeout(resolve, 3000));
        await page.keyboard.up(key);
      } catch {
        return; // The page closed.
      }
    }
  })();
  return {
    stop() {
      running = false;
    },
    done,
  };
}
