/**
 * One Generation Cache per shard (PERF-20, M24 contract §7.3, ADR 0132): the e2e files of a shard
 * that open a Look Target for a warm check (visual cases, frame-budget cases, `render_nodes`,
 * `look_targets`, `grass_bend`) open their pages in one shared browser context, so the IndexedDB
 * Generation Cache that the first cold open fills keeps later opens of the same Level and Quality
 * warm. Cold checks (`look_load`'s cold open, `?nocache=1`) keep fresh contexts.
 *
 * The context is created on first use for each browser (one per test process, as every e2e file of
 * a process launches its browser once) at device scale 1; its pages set their own viewport. Local
 * Settings never carry over: every page starts with an empty `localStorage`. Closing the browser
 * closes the context. Not a test file.
 *
 * @module
 */

import type { Browser, BrowserContext } from "playwright";

const contexts = new WeakMap<Browser, Promise<BrowserContext>>();

/** The shared context of `browser`: created on the first call, the same one afterwards. */
export function sharedCacheContext(browser: Browser): Promise<BrowserContext> {
  let context = contexts.get(browser);
  if (context === undefined) {
    context = createSharedContext(browser);
    contexts.set(browser, context);
    // A failed creation is not cached: the next call tries again.
    context.catch(() => contexts.delete(browser));
  }
  return context;
}

async function createSharedContext(browser: Browser): Promise<BrowserContext> {
  const context = await browser.newContext({ deviceScaleFactor: 1 });
  // Pages share IndexedDB (the Generation Cache) but never Local Settings left by an earlier page.
  // deno-lint-ignore no-window
  await context.addInitScript(() => window.localStorage.clear());
  return context;
}
