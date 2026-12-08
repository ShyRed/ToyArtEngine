/**
 * Profile reports (DEV-10; M18 contract §5.1): what `simulation.profiler.report()` and
 * `game.profiler.report()` return, plus {@link PROFILE_WINDOW_FRAMES} and the empty report a
 * profiler returns before it measured anything.
 *
 * @module
 */

import type { Phase } from "../schedule/phase.ts";

/** Mean, 95th percentile and maximum of one measurement over the window, ms. */
export interface ProfileStat {
  readonly mean: number;
  readonly p95: number;
  readonly max: number;
}

/** One System's timing over the window. */
export interface SystemTiming {
  readonly name: string;
  readonly phase: Phase;
  /** Mean ms per Frame (Tick Systems: summed over the Ticks of that Frame). */
  readonly meanMs: number;
  readonly maxMs: number;
  /** Mean runs per Frame (Tick Systems: Ticks per Frame). */
  readonly runsPerFrame: number;
}

/** A profile of the last {@link PROFILE_WINDOW_FRAMES} Frames at most. */
export interface ProfileReport {
  /** Frames in the window (at most PROFILE_WINDOW_FRAMES). */
  readonly frames: number;
  /** Whole Frame work (simulation.advance), ms. */
  readonly frameMs: ProfileStat;
  /** Tick phases (preTick, tick, postTick) per Frame, ms. */
  readonly simulationMs: ProfileStat;
  /** Frame phases input, preRender, render, postRender per Frame, ms (includes render.draw). */
  readonly renderCpuMs: ProfileStat;
  /** GPU time per Frame from timestamp queries; null when unavailable. Filled by render. */
  readonly gpuMs: ProfileStat | null;
  /** Sorted by meanMs, descending. */
  readonly systems: readonly SystemTiming[];
}

/** Frames a profiler keeps (its ring size). */
export const PROFILE_WINDOW_FRAMES = 120;

/** A new report of zero Frames (what a profiler that measured nothing returns). */
export function emptyProfileReport(): ProfileReport {
  const zero = (): ProfileStat => ({ mean: 0, p95: 0, max: 0 });
  return {
    frames: 0,
    frameMs: zero(),
    simulationMs: zero(),
    renderCpuMs: zero(),
    gpuMs: null,
    systems: [],
  };
}

/**
 * Mean, 95th percentile (nearest rank) and maximum of the first `count` values; zeros when `count`
 * is 0. Allocates one sorted copy (report time only).
 */
export function statOf(values: ArrayLike<number>, count: number): ProfileStat {
  if (count <= 0) return { mean: 0, p95: 0, max: 0 };
  const sorted = new Float64Array(count);
  let sum = 0;
  for (let i = 0; i < count; i++) {
    sorted[i] = values[i];
    sum += values[i];
  }
  sorted.sort();
  return {
    mean: sum / count,
    p95: sorted[Math.max(0, Math.ceil(count * 0.95) - 1)],
    max: sorted[count - 1],
  };
}
