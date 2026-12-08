/**
 * GPU time per Frame from WebGPU timestamp queries (DEV-10, PERF-08; M18 contract §5.3). The
 * renderer is created with `trackTimestamp: true`; three keeps it only when the device has
 * `timestamp-query` (WebGL2 never reports, so `gpuMs` stays null there). Timestamp writes are
 * switched on only while profiling or while Adaptive Quality's step-up probe runs; then the render
 * timestamps are resolved once per Frame (at most one resolve in flight), each result goes to the
 * Simulation profiler's `recordGpuMs`, and `renderer.stats.gpuMs` is their 0.5 s mean.
 *
 * Implementation note (render): §0.1 — on the pinned three 0.187 the calls are as the contract
 * names them: `new WebGPURenderer({ trackTimestamp: true })` and
 * `renderer.resolveTimestampsAsync("render")`, which returns the GPU ms of the last Frame it saw;
 * `renderer.backend.trackTimestamp` switches the timestamp writes per render pass.
 *
 * @module
 */

import type { MutableRenderStats } from "./render_backend.ts";
import type { WebGPURenderer } from "./three_types.ts";

/** Seconds over which `stats.gpuMs` is averaged. */
export const GPU_TIMING_WINDOW_SECONDS = 0.5;

/** Where GPU ms per Frame go while profiling (core `SimulationProfiler`, M18 §5.1). */
export interface GpuMsSink {
  readonly enabled: boolean;
  recordGpuMs(ms: number): void;
}

/** The renderer members timestamp queries use (three 0.187). */
interface TimestampRenderer {
  readonly backend: { trackTimestamp?: boolean };
  resolveTimestampsAsync?(type?: "render" | "compute"): Promise<number | undefined>;
}

/** Inputs of one {@link GpuTiming.frame} call (refilled in place by the backend). */
export interface GpuTimingFrame {
  /** Resolve timestamps this Frame (profiling or the step-up probe). */
  active: boolean;
  /** The Frame's real duration (s). */
  realDelta: number;
  /** The profiler, when the engine attached one. */
  sink: GpuMsSink | null;
}

/** GPU timing of one backend (see the module doc). */
export class GpuTiming {
  /** True when the device has `timestamp-query` and three kept timestamp tracking on. */
  readonly supported: boolean;
  /** The latest resolved GPU ms per Frame; NaN while inactive or unsupported. */
  lastMs = NaN;
  readonly #renderer: TimestampRenderer;
  readonly #stats: MutableRenderStats;
  #pending = false;
  #active = false;
  #sum = 0;
  #count = 0;
  #seconds = 0;
  #sink: GpuMsSink | null = null;
  readonly #onResolved = (ms: number | undefined): void => {
    this.#pending = false;
    if (!this.#active || typeof ms !== "number" || !(ms >= 0)) return;
    this.lastMs = ms;
    this.#sum += ms;
    this.#count++;
    const sink = this.#sink;
    if (sink !== null && sink.enabled) sink.recordGpuMs(ms);
  };
  readonly #onFailed = (): void => {
    this.#pending = false;
  };

  constructor(renderer: WebGPURenderer, backend: "webgpu" | "webgl2", stats: MutableRenderStats) {
    const timestamps = renderer as unknown as TimestampRenderer;
    this.#renderer = timestamps;
    this.#stats = stats;
    this.supported = backend === "webgpu" && timestamps.backend.trackTimestamp === true &&
      typeof timestamps.resolveTimestampsAsync === "function";
    if (timestamps.backend.trackTimestamp === true) timestamps.backend.trackTimestamp = false;
    stats.gpuMs = null;
  }

  /** After `render.draw`: switch timestamp writes, resolve this Frame's, update the mean. */
  frame(input: Readonly<GpuTimingFrame>): void {
    if (!this.supported) return;
    this.#sink = input.sink;
    const active = input.active;
    if (active !== this.#active) {
      this.#active = active;
      this.#renderer.backend.trackTimestamp = active;
      this.#sum = 0;
      this.#count = 0;
      this.#seconds = 0;
      if (!active) {
        this.lastMs = NaN;
        this.#stats.gpuMs = null;
      }
      return; // the writes start with the next Frame's passes
    }
    if (!active) return;
    if (!this.#pending) {
      this.#pending = true;
      this.#renderer.resolveTimestampsAsync!("render").then(this.#onResolved, this.#onFailed);
    }
    const realDelta = input.realDelta;
    if (realDelta > 0) this.#seconds += realDelta;
    if (this.#seconds >= GPU_TIMING_WINDOW_SECONDS && this.#count > 0) {
      this.#stats.gpuMs = this.#sum / this.#count;
      this.#sum = 0;
      this.#count = 0;
      this.#seconds = 0;
    }
  }

  /** Stops timestamp writes (backend disposal). */
  dispose(): void {
    this.#active = false;
    if (this.supported) this.#renderer.backend.trackTimestamp = false;
  }
}
