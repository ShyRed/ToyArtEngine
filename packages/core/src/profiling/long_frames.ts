/**
 * Long Frames (PERF-18; M23 contract §7): the {@link LongFrame} record, its {@link LongFrameCause}
 * and the {@link LONG_FRAME_MS} threshold. A Long Frame is a worked Frame whose duration (from one
 * Frame's start to the next's) is over {@link LONG_FRAME_MS}; `game.profiler.longFrames()` returns
 * the last ones while the profiler is enabled.
 *
 * @module
 */

/** Why the engine thinks a Frame was long (M23 §7.2). */
export type LongFrameCause =
  /** One System took at least half the Frame. */
  | "system"
  /** Render CPU took at least half the Frame. */
  | "render"
  /** A Work Queue completed work in this Frame and neither of the above holds. */
  | "work"
  /** The engine's measured time is under half the Frame: GC, the browser or other scripts. */
  | "outside";

/** One Long Frame as the engine saw it (M23 §7.2). */
export interface LongFrame {
  /** The worked Frame counter. */
  readonly frame: number;
  /** `performance.now()` at the Frame's start, ms. */
  readonly startMs: number;
  /** The Frame's duration, from its start to the next Frame's start, ms. */
  readonly frameMs: number;
  /** Time spent running Systems in this Frame, ms. */
  readonly simulationMs: number;
  /** Render CPU time of this Frame, ms. */
  readonly renderCpuMs: number;
  /** The slowest System of the Frame, or null. */
  readonly topSystem: { readonly name: string; readonly ms: number } | null;
  /** Work Queues whose `completed()` advanced in this Frame. */
  readonly work: readonly string[];
  /** Why the engine thinks the Frame was long. */
  readonly cause: LongFrameCause;
}

/**
 * The Long Frame threshold, ms: a worked Frame longer than this is a Long Frame. Equals
 * `limits.frame.longFrameMs` of the Budget File (`tools/perf/budgets.json`).
 */
export const LONG_FRAME_MS = 50;
