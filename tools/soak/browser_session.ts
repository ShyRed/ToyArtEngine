/**
 * The browser session of a soak (`--browser desktop|mobile`, M18 contract §16.3): one headless
 * Chromium page (`--enable-precise-memory-info`, SwiftShader WebGL2) opens the sandbox Open World
 * through the server as a tab-scoped guest, joins the bots' Room and walks its Player Character
 * in a loop with the keyboard. Every 10 s it reads `performance.memory.usedJSHeapSize`, then again
 * right after a full collection (CDP `HeapProfiler.collectGarbage`): the live heap the budget
 * check judges (ADR 0136; the raw reading holds garbage and is only reported);
 * {@link BrowserSession.collect} reads it right after a full collection, the live heap the growth
 * check compares, optionally once the
 * page is ready: the walk's key holds stop, the page settles ({@link pageReadiness}, M24 §3.5),
 * the reference is taken and the walk resumes; console errors are collected. Mobile: 390 × 844, touch, device scale 3, a 4× CPU throttle, `low`.
 *
 * @module
 */

import { type Browser, chromium, type Page } from "playwright";
import { pageReadiness, type PageSettle, READY_AT_ONCE } from "./page_readiness.ts";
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
   * `readyWithinMs`, first stops the walk's key holds and settles the page for up to that long
   * (`__toyart.settle`); the walk resumes after the measurement. `readiness` says what it reached
   * ("ready" without a wait), `pending` the busy Work Queues when it is "unsettled", and
   * `waitedMs`, `rounds` and `waitedFor` how the settle went.
   */
  collect(options?: { readonly readyWithinMs?: number }): Promise<LiveHeap & PageSettle>;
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
    /** The live heap: `usedJSHeapSize` right after a full collection, or null on a failure. */
    const liveHeapBytes = async (): Promise<number | null> => {
      try {
        await cdp.send("HeapProfiler.collectGarbage");
      } catch {
        return null; // The page is closing.
      }
      const bytes = await usedHeap();
      return bytes < 0 ? null : bytes;
    };
    const sample = async () => {
      const atS = options.elapsedS();
      const used = await usedHeap();
      if (used < 0) return;
      samples.push({ atS, usedJSHeapSize: used, liveBytes: await liveHeapBytes() });
    };
    await sample();
    const timer = setInterval(() => void sample(), options.intervalMs ?? 10_000);
    let walking = walkInLoop(page);
    let stopped = false;
    return {
      async collect(collectOptions = {}) {
        const readyWithinMs = collectOptions.readyWithinMs;
        let settle: PageSettle = READY_AT_ONCE;
        if (readyWithinMs !== undefined) {
          // Held keys keep the Character walking and the Open World streaming: release them first.
          walking.stop();
          await walking.done;
          settle = await page.evaluate(pageReadiness, readyWithinMs);
        }
        try {
          await cdp.send("HeapProfiler.collectGarbage");
          const live = { atS: options.elapsedS(), bytes: await usedHeap() };
          if (live.bytes < 0) throw new Error("the page reported no heap size");
          liveHeap.push(live);
          return { ...live, ...settle };
        } finally {
          if (readyWithinMs !== undefined && !stopped) walking = walkInLoop(page);
        }
      },
      async stop() {
        stopped = true;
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

/** How long the walk holds each key, ms. */
const WALK_LEG_MS = 3_000;

/**
 * Walks a square with the keyboard (forward, turn right) until stopped. `stop()` ends the current
 * key hold at once; `done` resolves once that key is released.
 */
function walkInLoop(page: Page): { stop(): void; done: Promise<void> } {
  let running = true;
  let endLeg = () => {};
  const keys = ["KeyW", "KeyD", "KeyS", "KeyA"];
  const done = (async () => {
    for (let leg = 0; running; leg++) {
      const key = keys[leg % keys.length];
      try {
        await page.keyboard.down(key);
        // stop() during the key press: release at once.
        if (running) {
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, WALK_LEG_MS);
            endLeg = () => {
              clearTimeout(timer);
              resolve();
            };
          });
        }
        await page.keyboard.up(key);
      } catch {
        return; // The page closed.
      }
    }
  })();
  return {
    stop() {
      running = false;
      endLeg();
    },
    done,
  };
}
