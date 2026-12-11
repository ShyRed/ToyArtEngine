/**
 * The Simulation profiler (DEV-10; M18 contract §5.1): per-System timings into preallocated rings,
 * off by default, zero allocation per Frame (I2).
 *
 * The Simulation loop records into the profiler directly: it reads {@link RingSimulationProfiler.enabled}
 * once per Frame (`beginFrame`), and while profiling adds each System's and phase's elapsed ms to
 * the `systemMs` / `phaseMs` accumulators (typed arrays, so no number crosses a call boundary).
 * `endFrame` copies the accumulators into ring slot `frame mod PROFILE_WINDOW_FRAMES`. Profiling
 * off costs one boolean branch per System call and nothing else. `report()` is the only allocation.
 *
 * Long Frames (M23 §7.2): a Frame's duration runs from its start to the next Frame's start, so a
 * Frame is judged at the next `beginFrame`, while `systemMs` and `phaseMs` still hold its numbers.
 * Over {@link LONG_FRAME_MS} it goes into the {@link LongFrameRing} with its slowest System and the
 * Work Queues whose `completed()` advanced between the two starts. The queues' counters are read
 * once per profiled Frame either way, into a Map keyed by queue (allocation-free once seen).
 * `resetLongFrameClock()` drops the held Frame, so a gap the loop leaves on purpose (hidden page,
 * idle or still frame rate, `step()`) is never judged.
 *
 * @module
 */

import { type Phase, PHASES } from "../schedule/phase.ts";
import {
  emptyProfileReport,
  PROFILE_WINDOW_FRAMES,
  type ProfileReport,
  statOf,
  type SystemTiming,
} from "./profile_report.ts";
import { LONG_FRAME_FIELD, LONG_FRAME_MS, type LongFrame, LongFrameRing } from "./long_frames.ts";
import type { WorkQueue } from "../work/work_queue.ts";
import {
  clearUserTiming,
  markFrame,
  measure,
  PHASE_MEASURES,
  USER_TIMING_CLEAR_FRAMES,
} from "./user_timing.ts";

/** `simulation.profiler`. */
export interface SimulationProfiler {
  readonly enabled: boolean;
  /** Starts measuring; `marks` also writes User Timing marks per Frame and phase. */
  enable(options?: { readonly marks?: boolean }): void;
  disable(): void;
  /** Builds a report from the rings (allocates; call at most a few times per second). */
  report(): ProfileReport;
  /** Render reports GPU ms per Frame here (no allocation). */
  recordGpuMs(ms: number): void;
  /**
   * The last `LONG_FRAME_RING` (64) Long Frames since profiling was enabled, oldest first (copies;
   * M23 §7.2). Empty while profiling never ran.
   */
  longFrames(): LongFrame[];
  /**
   * Starts a fresh Long Frame clock: the Frame that ended last (or the one running now) is not
   * judged against the gap to the next Frame start (M23 §7.2). A loop calls it when it leaves a gap
   * on purpose (the page was hidden, the frame rate is `idle` or `still`), so a deliberate pause
   * never shows up as a Long Frame. No allocation; a no-op while profiling is off.
   */
  resetLongFrameClock(): void;
}

/** One System the profiler measures: its full name and phase (index = position in the list). */
export interface ProfiledSystem {
  readonly name: string;
  readonly phase: Phase;
}

/** Index of each phase in {@link PHASES} (the `phaseMs` slot). */
export const PHASE_INDEX: Readonly<Record<Phase, number>> = /* @__PURE__ */ Object.freeze(
  Object.fromEntries(PHASES.map((phase, index) => [phase, index])) as Record<Phase, number>,
);

/** True for the Tick phases (summed into `simulationMs`). */
const TICK_PHASE_FLAGS = /* @__PURE__ */ PHASES.map((phase) =>
  phase === "preTick" || phase === "tick" || phase === "postTick"
);

const WINDOW = PROFILE_WINDOW_FRAMES;

/** Internal: the profiler of one Simulation (see the module doc). */
export class RingSimulationProfiler implements SimulationProfiler {
  enabled = false;
  /** True while enabled with `marks`. */
  marks = false;
  /** The clock profiling reads (SimulationOptions.now), ms. */
  readonly now: () => number;
  /** ms per System in the current Frame; the loop adds to it. */
  readonly systemMs: Float64Array;
  /** Runs per System in the current Frame; the loop adds to it. */
  readonly systemRuns: Uint32Array;
  /** ms per phase (PHASE_INDEX) in the current Frame; the loop adds to it. */
  readonly phaseMs: Float64Array = new Float64Array(PHASES.length);
  /** Index of the `render.draw` System (measured with marks), or -1. */
  readonly drawIndex: number;

  readonly #systems: readonly ProfiledSystem[];
  readonly #ringSystemMs: Float64Array;
  readonly #ringSystemRuns: Uint32Array;
  readonly #ringFrameMs = new Float64Array(WINDOW);
  readonly #ringSimulationMs = new Float64Array(WINDOW);
  readonly #ringRenderMs = new Float64Array(WINDOW);
  /** GPU ms per slot; NaN when render reported nothing for that Frame. */
  readonly #ringGpuMs = new Float64Array(WINDOW).fill(Number.NaN);
  /** Frames recorded since enable(). */
  #frames = 0;
  /** True between beginFrame and endFrame of a Frame that is measured. */
  #inFrame = false;
  /**
   * Start of the Frame [0], of the running phase [1] and of the next Frame [2]; the measured
   * Frame's simulation [3] and render CPU [4] ms (typed slots: no boxed numbers).
   */
  readonly #times = new Float64Array(5);
  /** GPU ms reported for the current Frame (NaN: none yet). */
  readonly #gpuMs = new Float64Array([Number.NaN]);
  /** Frames since the last User Timing clear. */
  #marksSinceClear = 0;
  /** The last Long Frames (M23 §7.2). */
  readonly #longFrames = new LongFrameRing();
  /** The Game's Work Queues (the registry's live list). */
  readonly #workQueues: readonly WorkQueue[];
  /** Each queue's `completed()` at the last profiled Frame start. */
  readonly #completed = new Map<WorkQueue, number>();
  /** True when the last profiled Frame ended and waits for the next start to get its duration. */
  #held = false;
  /** True when the running Frame must not be held for judging (the clock reset during it). */
  #unjudged = false;

  /**
   * `workQueues` is the registry's live list (`WorkQueuesSeams.liveQueues`): the Work Queues a Long
   * Frame names come from it.
   */
  constructor(
    systems: readonly ProfiledSystem[],
    now: () => number,
    workQueues: readonly WorkQueue[] = [],
  ) {
    this.#systems = systems;
    this.now = now;
    this.#workQueues = workQueues;
    this.systemMs = new Float64Array(systems.length);
    this.systemRuns = new Uint32Array(systems.length);
    this.#ringSystemMs = new Float64Array(systems.length * WINDOW);
    this.#ringSystemRuns = new Uint32Array(systems.length * WINDOW);
    this.drawIndex = systems.findIndex((system) => system.name === "render.draw");
  }

  enable(options?: { readonly marks?: boolean }): void {
    if (!this.enabled) {
      this.#frames = 0;
      this.#ringGpuMs.fill(Number.NaN);
      this.#longFrames.clear();
      this.#completed.clear();
      this.#held = false;
    }
    this.enabled = true;
    this.marks = options?.marks === true;
  }

  disable(): void {
    this.enabled = false;
    this.marks = false;
    this.#held = false;
  }

  longFrames(): LongFrame[] {
    return this.#longFrames.toArray();
  }

  resetLongFrameClock(): void {
    this.#held = false;
    // A Frame still running when the clock resets is not judged either.
    this.#unjudged = this.#inFrame;
  }

  recordGpuMs(ms: number): void {
    if (this.enabled && Number.isFinite(ms) && ms >= 0) this.#gpuMs[0] = ms;
  }

  /**
   * Starts a Frame; returns true when it is measured (the loop's one flag per Frame). `lastFrame`
   * is the worked Frame counter before this Frame (the number of the Frame that just ended).
   */
  beginFrame(lastFrame: number): boolean {
    if (!this.enabled) {
      this.#inFrame = false;
      this.#held = false;
      return false;
    }
    this.#times[2] = this.now();
    if (this.#held) this.#judgeLastFrame(lastFrame);
    else this.#readWork(false);
    this.#held = false;
    this.#unjudged = false;
    this.#inFrame = true;
    this.systemMs.fill(0);
    this.systemRuns.fill(0);
    this.phaseMs.fill(0);
    if (this.marks) {
      if (++this.#marksSinceClear >= USER_TIMING_CLEAR_FRAMES) {
        this.#marksSinceClear = 0;
        clearUserTiming();
      }
      markFrame();
    }
    this.#times[0] = this.#times[2];
    return true;
  }

  /** Starts timing a phase run (phases never nest). */
  startPhase(): void {
    this.#times[1] = this.now();
  }

  /** Adds the phase run started by `startPhase` to `phaseMs`; with marks, writes its measure. */
  endPhase(phaseIndex: number): void {
    const start = this.#times[1];
    const end = this.now();
    this.phaseMs[phaseIndex] += end - start;
    if (this.marks) measure(PHASE_MEASURES[phaseIndex], start, end);
  }

  /** Ends a measured Frame: copies the accumulators into the ring. */
  endFrame(): void {
    if (!this.#inFrame) return;
    this.#inFrame = false;
    const slot = this.#frames % WINDOW;
    this.#ringFrameMs[slot] = this.now() - this.#times[0];
    let simulation = 0;
    let render = 0;
    const phases = this.phaseMs;
    for (let i = 0; i < phases.length; i++) {
      if (TICK_PHASE_FLAGS[i]) simulation += phases[i];
      else render += phases[i];
    }
    this.#ringSimulationMs[slot] = simulation;
    this.#ringRenderMs[slot] = render;
    this.#times[3] = simulation;
    this.#times[4] = render;
    this.#held = !this.#unjudged;
    this.#unjudged = false;
    this.#ringGpuMs[slot] = this.#gpuMs[0];
    this.#gpuMs[0] = Number.NaN;
    const offset = slot * this.systemMs.length;
    this.#ringSystemMs.set(this.systemMs, offset);
    this.#ringSystemRuns.set(this.systemRuns, offset);
    this.#frames++;
  }

  /**
   * The Frame that just ended (from its start to now, the next start): records it as a Long Frame
   * when it is over {@link LONG_FRAME_MS}, and reads the Work Queue counters either way.
   */
  #judgeLastFrame(frame: number): void {
    const times = this.#times;
    const frameMs = times[2] - times[0];
    if (!(frameMs > LONG_FRAME_MS)) {
      this.#readWork(false);
      return;
    }
    const ring = this.#longFrames;
    const next = ring.next;
    next[LONG_FRAME_FIELD.frame] = frame;
    next[LONG_FRAME_FIELD.startMs] = times[0];
    next[LONG_FRAME_FIELD.frameMs] = frameMs;
    next[LONG_FRAME_FIELD.simulationMs] = times[3];
    next[LONG_FRAME_FIELD.renderCpuMs] = times[4];
    const systemMs = this.systemMs;
    let top = -1;
    for (let i = 0; i < systemMs.length; i++) {
      if (systemMs[i] > 0 && (top < 0 || systemMs[i] > systemMs[top])) top = i;
    }
    if (top >= 0) {
      ring.nextTopSystem = this.#systems[top].name;
      next[LONG_FRAME_FIELD.topSystemMs] = systemMs[top];
    }
    this.#readWork(true);
    ring.commit();
  }

  /**
   * Reads each Work Queue's `completed()` once; with `record`, names the queues that advanced
   * since the last read in the Long Frame being recorded. A queue seen for the first time only
   * sets its baseline.
   */
  #readWork(record: boolean): void {
    const queues = this.#workQueues;
    const completed = this.#completed;
    for (let i = 0; i < queues.length; i++) {
      const queue = queues[i];
      const count = queue.completed();
      const last = completed.get(queue);
      if (last === count) continue;
      completed.set(queue, count);
      if (record && last !== undefined) this.#longFrames.addWork(queue.name);
    }
  }

  report(): ProfileReport {
    const frames = Math.min(this.#frames, WINDOW);
    if (frames === 0) return emptyProfileReport();
    const gpu: number[] = [];
    for (let slot = 0; slot < frames; slot++) {
      const value = this.#ringGpuMs[slot];
      if (!Number.isNaN(value)) gpu.push(value);
    }
    return {
      frames,
      frameMs: statOf(this.#ringFrameMs, frames),
      simulationMs: statOf(this.#ringSimulationMs, frames),
      renderCpuMs: statOf(this.#ringRenderMs, frames),
      gpuMs: gpu.length === 0 ? null : statOf(gpu, gpu.length),
      systems: this.#systemTimings(frames),
    };
  }

  /** One SystemTiming per System over the first `frames` slots, slowest first. */
  #systemTimings(frames: number): SystemTiming[] {
    const count = this.#systems.length;
    const timings: SystemTiming[] = [];
    for (let index = 0; index < count; index++) {
      let sum = 0;
      let max = 0;
      let runs = 0;
      for (let slot = 0; slot < frames; slot++) {
        const ms = this.#ringSystemMs[slot * count + index];
        sum += ms;
        if (ms > max) max = ms;
        runs += this.#ringSystemRuns[slot * count + index];
      }
      const { name, phase } = this.#systems[index];
      timings.push({ name, phase, meanMs: sum / frames, maxMs: max, runsPerFrame: runs / frames });
    }
    return timings.sort((a, b) => b.meanMs - a.meanMs);
  }
}
