/**
 * A main-thread log for timing-sensitive e2e specs (M18 contract §17): the page's long animation
 * frames (`long-animation-frame` entries with the scripts that ran in them), its Dynamic
 * Resolution scale changes and the frame rate target, so a timing assertion that fails on a CI
 * runner says what held the page up instead of only that something did. Not a test file (no
 * `_test`/`.e2e` suffix).
 *
 * @module
 */

import type { Page } from "playwright";

/** One long animation frame as the log keeps it. */
export interface LongFrame {
  /** `performance.now()` at its start, ms. */
  readonly at: number;
  readonly durationMs: number;
  /** The scripts that ran longest in it: `invoker @ file:function duration`. */
  readonly scripts: readonly string[];
}

/** What {@link readMainThreadLog} returns. */
export interface MainThreadLog {
  readonly now: number;
  readonly longFrames: readonly LongFrame[];
  /** `[performance.now(), scale]` at every Dynamic Resolution change. */
  readonly scaleChanges: readonly (readonly [number, number])[];
  /** `[performance.now(), "targetFps reason"]` at every frame rate target change. */
  readonly frameRate: readonly (readonly [number, string])[];
}

/** Long animation frames at least this long are kept, ms. */
const LONG_FRAME_MS = 50;

/** Starts logging in `page` (once per page; the log lives in `globalThis.__mainThreadLog`). */
export async function startMainThreadLog(page: Page): Promise<void> {
  await page.evaluate((minMs) => {
    type Script = {
      invoker?: string;
      sourceURL?: string;
      sourceFunctionName?: string;
      duration: number;
    };
    type Entry = { startTime: number; duration: number; scripts?: Script[] };
    const log = {
      longFrames: [] as { at: number; durationMs: number; scripts: string[] }[],
      scaleChanges: [] as [number, number][],
      frameRate: [] as [number, string][],
    };
    Object.assign(globalThis, { __mainThreadLog: log });
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as unknown as Entry[]) {
          if (entry.duration < minMs) continue;
          const scripts = [...(entry.scripts ?? [])].sort((a, b) => b.duration - a.duration)
            .slice(0, 3).map((script) =>
              `${script.invoker ?? "?"} @ ${(script.sourceURL ?? "").split("/").pop()}:${
                script.sourceFunctionName ?? ""
              } ${Math.round(script.duration)} ms`
            );
          log.longFrames.push({
            at: Math.round(entry.startTime),
            durationMs: Math.round(entry.duration),
            scripts,
          });
        }
      }).observe({ type: "long-animation-frame", buffered: false });
    } catch {
      // A browser without long animation frames logs scale and frame rate changes only.
    }
    type Game = {
      renderer?: { dynamicResolution?: { scale: number } };
      frameRate?: { state: { targetFps: number; reason: string } };
    };
    let scale = NaN;
    let rate = "";
    setInterval(() => {
      const game = (globalThis as unknown as { game?: Game }).game;
      const now = Math.round(performance.now());
      const nextScale = game?.renderer?.dynamicResolution?.scale ?? NaN;
      if (nextScale === nextScale && nextScale !== scale) log.scaleChanges.push([now, nextScale]);
      scale = nextScale;
      const state = game?.frameRate?.state;
      const nextRate = state === undefined ? "" : `${state.targetFps.toFixed(0)} ${state.reason}`;
      if (nextRate !== rate) log.frameRate.push([now, nextRate]);
      rate = nextRate;
    }, 100);
  }, LONG_FRAME_MS);
}

/** The log so far (empty when {@link startMainThreadLog} did not run on this page). */
export function readMainThreadLog(page: Page): Promise<MainThreadLog> {
  return page.evaluate(() => {
    const log = (globalThis as unknown as { __mainThreadLog?: Omit<MainThreadLog, "now"> })
      .__mainThreadLog;
    return {
      now: Math.round(performance.now()),
      longFrames: log?.longFrames ?? [],
      scaleChanges: log?.scaleChanges ?? [],
      frameRate: log?.frameRate ?? [],
    };
  });
}

/** A few lines for an assertion message: the longest frames, the scale and frame rate changes. */
export function formatMainThreadLog(log: MainThreadLog, label = "page"): string {
  const longest = [...log.longFrames].sort((a, b) => b.durationMs - a.durationMs).slice(0, 8);
  return [
    `${label} main thread at ${log.now} ms: ${log.longFrames.length} frames ≥ ${LONG_FRAME_MS} ms`,
    ...longest.map((frame) =>
      `  ${frame.durationMs} ms at ${frame.at}: ${frame.scripts.join("; ") || "no script"}`
    ),
    `  dynamic resolution: ${
      log.scaleChanges.map(([at, scale]) => `${scale} at ${at}`).join(", ") || "no change"
    }`,
    `  frame rate: ${log.frameRate.map(([at, rate]) => `${rate} at ${at}`).join(", ")}`,
  ].join("\n");
}

/** {@link readMainThreadLog} and {@link formatMainThreadLog}; a closed page gives a note instead. */
export async function describeMainThread(page: Page, label = "page"): Promise<string> {
  try {
    return formatMainThreadLog(await readMainThreadLog(page), label);
  } catch (error) {
    return `${label} main thread log unavailable: ${
      error instanceof Error ? error.message : error
    }`;
  }
}

/**
 * Runs `check`; when it throws, rethrows with the main-thread logs of `pages` appended to the
 * message (the original error stays the `cause`).
 */
export async function explainedByMainThread<T>(
  pages: readonly { readonly page: Page; readonly label: string }[],
  check: () => Promise<T>,
): Promise<T> {
  try {
    return await check();
  } catch (error) {
    const logs = await Promise.all(pages.map(({ page, label }) => describeMainThread(page, label)));
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${message}\n${logs.join("\n")}`, { cause: error });
  }
}
