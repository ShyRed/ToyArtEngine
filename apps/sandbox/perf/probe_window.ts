/**
 * The measuring window of `deno task probe:fps` (M23 contract §7.4): starting right after the
 * warm-up (ready and settled, §7.1), it records every Frame of the window and every Long Frame the
 * engine saw in it. `__toyart.frameTimes()` keeps only 600 Frames and `perf().longFrames` only 64,
 * so the window polls both every {@link PROBE_POLL_MS} and stitches the Frames by the growth of
 * `state().frame` (`appendNewFrames`); Long Animation Frames are captured alongside
 * (`loaf_observer.ts`). Needs a page; the logic it feeds is pure and tested.
 *
 * @module
 */

import type { Page } from "playwright";
import type { LongFrame, RenderPassReport } from "@toyart/engine"; // also the Window.__toyart declaration
import { appendNewFrames } from "./frame_stats.ts";
import { installLoafObserver, type LoafEntry, takeLoafEntries } from "./loaf_observer.ts";

/**
 * How often the window reads the page, ms: well under the 600 Frames of `frameTimes()` at 60 fps
 * (10 s), and few enough reads not to disturb the Frames measured.
 */
export const PROBE_POLL_MS = 4_000;

/** What one measuring window recorded. */
export interface ProbeWindow {
  /** `performance.now()` in the page at the window's start, ms. */
  readonly startMs: number;
  /** The window's measured length, s (the last poll's time minus the start). */
  readonly windowSeconds: number;
  /** Every Frame duration of the window, ms, oldest first. */
  readonly frameTimes: readonly number[];
  /** Frames the 600-Frame ring dropped between two polls (0 when every Frame was read). */
  readonly missedFrames: number;
  /** Every Long Frame the engine reported during the window (polls overlap; not filtered). */
  readonly longFrames: readonly LongFrame[];
  /** Long Animation Frames of the window; empty where the browser has none. */
  readonly loafs: readonly LoafEntry[];
  /** Whether the browser reports Long Animation Frames. */
  readonly loafSupported: boolean;
  /** The Render Pass Report of the last poll (null headless or before M24). */
  readonly renderPasses: RenderPassReport | null;
}

/** One read of the page. */
interface Poll {
  readonly nowMs: number;
  readonly frame: number;
  readonly frameTimes: number[];
  readonly longFrames: LongFrame[];
  readonly renderPasses: RenderPassReport | null;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Reads the Frame counter, the Frame times and the Long Frames in one evaluation. */
function poll(page: Page): Promise<Poll> {
  return page.evaluate(async () => {
    // deno-lint-ignore no-window
    const toyart = window.__toyart!;
    const perf = await toyart.perf();
    const report = perf.report as { renderPasses?: RenderPassReport | null };
    return {
      nowMs: performance.now(),
      frame: toyart.state().frame,
      frameTimes: toyart.frameTimes(),
      longFrames: perf.longFrames,
      renderPasses: report.renderPasses ?? null,
    };
  });
}

/**
 * Measures a window of `seconds` in `page` (profiling must be enabled: `?profile=1` or a first
 * `perf()` call). Call it right after the warm-up.
 */
export async function measureWindow(page: Page, seconds: number): Promise<ProbeWindow> {
  const loafSupported = await installLoafObserver(page);
  const start = await poll(page);
  const frameTimes: number[] = [];
  const longFrames: LongFrame[] = [];
  let last = start;
  let missedFrames = 0;
  const endMs = start.nowMs + seconds * 1000;
  while (last.nowMs < endMs) {
    await delay(Math.min(PROBE_POLL_MS, endMs - last.nowMs));
    const next = await poll(page);
    missedFrames += appendNewFrames(frameTimes, next.frameTimes, next.frame - last.frame);
    longFrames.push(...next.longFrames);
    last = next;
  }
  return {
    startMs: start.nowMs,
    windowSeconds: (last.nowMs - start.nowMs) / 1000,
    frameTimes,
    missedFrames,
    longFrames,
    loafs: await takeLoafEntries(page),
    loafSupported,
    renderPasses: last.renderPasses,
  };
}
