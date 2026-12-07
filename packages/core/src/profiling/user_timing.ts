/**
 * User Timing marks of the Simulation profiler (DEV-10; M18 contract §5.1), written only while
 * profiling with `marks`: `performance.mark("toyart:frame")` per Frame and a
 * `performance.measure("toyart:<phase>")` per phase run and per `render.draw` run, never per
 * System. Browser timelines (the Performance panel) show them; the entries are cleared every
 * {@link USER_TIMING_CLEAR_FRAMES} Frames so the buffer stays small.
 *
 * Environments without User Timing (`performance.mark` missing) write nothing.
 *
 * @module
 */

import { PHASES } from "../schedule/phase.ts";

/** The mark written at the start of every Frame. */
export const FRAME_MARK = "toyart:frame";
/** The measure of the renderer's draw System. */
export const DRAW_MEASURE = "toyart:render.draw";
/** Frames between two clears of the profiler's marks and measures. */
export const USER_TIMING_CLEAR_FRAMES = 600;

/** The measure name per phase ("toyart:tick", "toyart:preRender", …), built once. */
export const PHASE_MEASURES: readonly string[] = /* @__PURE__ */ PHASES.map((phase) =>
  `toyart:${phase}`
);

/** The part of `performance` the marks use. */
interface UserTiming {
  mark?(name: string): unknown;
  measure?(name: string, options: { start: number; end: number }): unknown;
  clearMarks?(name?: string): void;
  clearMeasures?(name?: string): void;
}

const timing = (globalThis as { performance?: UserTiming }).performance;
const supported = typeof timing?.mark === "function" && typeof timing.measure === "function";

/** Writes the Frame mark. */
export function markFrame(): void {
  if (supported) timing!.mark!(FRAME_MARK);
}

/** Writes one measure from `start` to `end` (ms on the `performance.now()` clock). */
export function measure(name: string, start: number, end: number): void {
  if (supported) timing!.measure!(name, { start, end });
}

/** Removes the profiler's marks and measures (other entries stay). */
export function clearUserTiming(): void {
  if (!supported) return;
  timing!.clearMarks?.(FRAME_MARK);
  for (const name of PHASE_MEASURES) timing!.clearMeasures?.(name);
  timing!.clearMeasures?.(DRAW_MEASURE);
}
