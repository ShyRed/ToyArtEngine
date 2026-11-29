/**
 * The three-pass flush of `ui.flush` (M05 contract §3.4): evaluate (selectors, timers, theme and
 * anchor math: no DOM access), read (`schedule.read` callbacks and part reads), write (watchers,
 * part writes, then `schedule.write` callbacks). Every part of the runtime takes part through the
 * {@link UiFramePart} hooks, in the order the composition lists them.
 *
 * @module
 */

import type { UiScheduleRuntime } from "./schedule.ts";

/** What one flush knows about the Frame. */
export interface UiFrameInfo {
  /** Seconds of real time since the previous Frame (`time.realDelta`; 0 under `step`). */
  readonly realDelta: number;
  /** Interpolation factor of the Frame (`time.alpha`). */
  readonly alpha: number;
}

/** A part of the ui runtime that takes part in the flush (every hook optional). */
export interface UiFramePart {
  /** Evaluate pass: computations only, no DOM access. */
  evaluate?(frame: UiFrameInfo): void;
  /** Read pass: DOM reads (measurements) only. */
  read?(): void;
  /** Write pass: DOM writes only, never layout reads. */
  write?(): void;
  /** Teardown (Game stop). */
  dispose?(): void;
}

/** Runs one flush over `parts` (in order) and the schedule: evaluate, read, write. */
export function flushFrame(
  parts: readonly UiFramePart[],
  schedule: UiScheduleRuntime,
  frame: UiFrameInfo,
): void {
  for (let i = 0; i < parts.length; i++) parts[i].evaluate?.(frame);
  schedule.runReads();
  for (let i = 0; i < parts.length; i++) parts[i].read?.();
  for (let i = 0; i < parts.length; i++) parts[i].write?.();
  schedule.runWrites();
}
