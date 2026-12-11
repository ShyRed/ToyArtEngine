/**
 * The Long Animation Frame capture of `deno task probe:fps` (M23 contract §7.3, §7.4): a
 * `PerformanceObserver` of type `long-animation-frame` installed in the page at the end of the
 * warm-up, keeping each entry's time span and its top three scripts by duration (`sourceURL`,
 * `sourceFunctionName`, `invoker`). Browsers without Long Animation Frames (Firefox, WebKit) give
 * no entries, and the probe attributes from the engine's Long Frame record alone.
 *
 * The in-page function is self-contained (Playwright serializes it); {@link topScripts} is the pure
 * selection it mirrors, tested in `long_frame_attribution_test.ts`.
 *
 * @module
 */

import type { Page } from "playwright";

/** How many scripts of one Long Animation Frame are kept (M23 §7.3). */
export const LOAF_TOP_SCRIPTS = 3;

/** How many Long Animation Frames the page keeps (a hang guard: the window has far fewer). */
export const LOAF_MAX_ENTRIES = 2_000;

/** One script of a Long Animation Frame (`PerformanceScriptTiming`, the fields the probe keeps). */
export interface LoafScript {
  /** `performance.now()` time the script started, ms. */
  readonly startMs: number;
  readonly durationMs: number;
  readonly sourceURL: string;
  readonly sourceFunctionName: string;
  /** What called the script, e.g. `FrameRequestCallback`, `DOMWindow.onmessage`. */
  readonly invoker: string;
  /** `user-callback`, `event-listener`, `resolve-promise`, `reject-promise`, `classic-script`, ... */
  readonly invokerType: string;
}

/** One Long Animation Frame entry (the fields the probe keeps). */
export interface LoafEntry {
  readonly startMs: number;
  readonly durationMs: number;
  /** The top {@link LOAF_TOP_SCRIPTS} scripts by duration, longest first. */
  readonly scripts: readonly LoafScript[];
}

/** The `count` longest scripts, longest first (ties keep their order). */
export function topScripts(
  scripts: readonly LoafScript[],
  count = LOAF_TOP_SCRIPTS,
): LoafScript[] {
  return [...scripts].sort((a, b) => b.durationMs - a.durationMs).slice(0, count);
}

/**
 * True when `script` is a requestAnimationFrame callback: the engine's Frame callback runs as one
 * (a script outside it is a candidate `script:<function>` attribution, §7.3).
 */
export function isFrameCallback(script: LoafScript): boolean {
  return script.invokerType === "user-callback" && script.invoker.includes("FrameRequestCallback");
}

/** The page global the observer writes to. */
interface LoafWindow {
  __toyartLoaf?: { entries: LoafEntry[]; supported: boolean };
}

/**
 * Starts capturing Long Animation Frames in `page` (entries from now on; a second call restarts).
 * Resolves whether the browser supports them.
 */
export function installLoafObserver(page: Page): Promise<boolean> {
  return page.evaluate(
    ({ top, max }) => {
      const store = { entries: [] as LoafEntry[], supported: false };
      (globalThis as LoafWindow).__toyartLoaf = store;
      const types = (PerformanceObserver as { supportedEntryTypes?: readonly string[] })
        .supportedEntryTypes ?? [];
      if (!types.includes("long-animation-frame")) return false;
      store.supported = true;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (store.entries.length >= max) return;
          const raw = (entry as unknown as { scripts?: readonly Record<string, unknown>[] })
            .scripts ?? [];
          const scripts = raw.map((script) => ({
            startMs: Number(script.startTime ?? 0),
            durationMs: Number(script.duration ?? 0),
            sourceURL: String(script.sourceURL ?? ""),
            sourceFunctionName: String(script.sourceFunctionName ?? ""),
            invoker: String(script.invoker ?? ""),
            invokerType: String(script.invokerType ?? ""),
          }));
          scripts.sort((a, b) => b.durationMs - a.durationMs);
          store.entries.push({
            startMs: entry.startTime,
            durationMs: entry.duration,
            scripts: scripts.slice(0, top),
          });
        }
      }).observe({ type: "long-animation-frame", buffered: false });
      return true;
    },
    { top: LOAF_TOP_SCRIPTS, max: LOAF_MAX_ENTRIES },
  );
}

/** The Long Animation Frames captured since {@link installLoafObserver} (empty without support). */
export function takeLoafEntries(page: Page): Promise<LoafEntry[]> {
  return page.evaluate(() => (globalThis as LoafWindow).__toyartLoaf?.entries ?? []);
}
