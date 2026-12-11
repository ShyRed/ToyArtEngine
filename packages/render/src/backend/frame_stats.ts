/**
 * `renderer.stats` and `renderer.frameTimes()` (M01 §7, M03 §8.3, §8.6): per-Frame draw counts,
 * the cumulative build counters, live programs and materials, fps and Frame time means over 0.5 s,
 * and the last 600 Frame durations. A capture is not a Frame, so it never reaches this file.
 * Since M24 (§4.2): `stats.passes` is the pass counter's report, published in the same window as
 * `drawCalls` (from `info.reset()` to this update), so its sums equal the totals (I3).
 *
 * @module
 */

import type { MutableRenderStats } from "./render_backend.ts";
import { FrameTimes } from "./frame_times.ts";
import type { MutableGeneratedStats } from "./generated/generated_content.ts";
import { EMPTY_GENERATED_STATS } from "./generated/generated_types.ts";
import {
  EMPTY_OWNER_BATCH_STATS,
  type MutableOwnerBatchStats,
} from "../impostors/impostor_types.ts";
import type { RenderCountersApi } from "./seams.ts";
import type { RenderPassCounter } from "./passes/render_pass_counter.ts";
import type { WebGPURenderer } from "./three_types.ts";

/** Seconds over which fps and frame time are averaged. */
const STATS_WINDOW_SECONDS = 0.5;

/** The stats of one backend. */
export class FrameStats {
  readonly times = new FrameTimes();
  readonly #stats: MutableRenderStats;
  /** `renderer.stats.generated`, written in place each Frame (M11 §11.7). */
  readonly generated: MutableGeneratedStats;
  /** `renderer.stats.owners`, written in place each Frame (M23 §4.7). */
  readonly owners: MutableOwnerBatchStats;
  readonly #passes: RenderPassCounter | null;
  #frames = 0;
  #seconds = 0;

  /** `passes`: the renderer's pass counter (M24 §4.2), whose report becomes `stats.passes`. */
  constructor(stats: MutableRenderStats, passes: RenderPassCounter | null = null) {
    this.#stats = stats;
    this.generated = { ...EMPTY_GENERATED_STATS };
    stats.generated = this.generated;
    this.owners = { ...EMPTY_OWNER_BATCH_STATS };
    stats.owners = this.owners;
    this.#passes = passes;
    if (passes !== null) stats.passes = passes.report;
  }

  /** After `render.draw`: counts of this Frame and the window means. Allocation-free. */
  update(
    renderer: Pick<WebGPURenderer, "info">,
    counters: RenderCountersApi,
    visibleObjects: number,
    materials: number,
    realDelta: number,
  ): void {
    const info = renderer.info.render;
    const stats = this.#stats;
    stats.drawCalls = info.drawCalls;
    stats.triangles = info.triangles;
    this.#passes?.publish(); // M24 §4.2: the same window as drawCalls
    stats.objects = visibleObjects;
    stats.programs = counters.programs;
    stats.nodeBuilds = counters.nodeBuilds;
    stats.pipelinesCreated = counters.pipelinesCreated;
    stats.pipelines = counters.pipelines; // M21 §9.2
    stats.pipelinesSinceWarmUp = counters.pipelinesSinceWarmUp;
    stats.materials = materials;
    if (realDelta <= 0) return; // step() Frames have no real duration
    this.times.record(realDelta * 1000);
    this.#frames++;
    this.#seconds += realDelta;
    if (this.#seconds >= STATS_WINDOW_SECONDS) {
      stats.fps = this.#frames / this.#seconds;
      stats.frameMs = (this.#seconds * 1000) / this.#frames;
      this.#frames = 0;
      this.#seconds = 0;
    }
  }
}
