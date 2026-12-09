/**
 * `renderer.stats` and `renderer.frameTimes()` (M01 §7, M03 §8.3, §8.6): per-Frame draw counts,
 * the cumulative build counters, live programs and materials, fps and Frame time means over 0.5 s,
 * and the last 600 Frame durations. A capture is not a Frame, so it never reaches this file.
 *
 * @module
 */

import type { MutableRenderStats } from "./render_backend.ts";
import { FrameTimes } from "./frame_times.ts";
import type { MutableGeneratedStats } from "./generated/generated_content.ts";
import { EMPTY_GENERATED_STATS } from "./generated/generated_types.ts";
import type { RenderCountersApi } from "./seams.ts";
import type { WebGPURenderer } from "./three_types.ts";

/** Seconds over which fps and frame time are averaged. */
const STATS_WINDOW_SECONDS = 0.5;

/** The stats of one backend. */
export class FrameStats {
  readonly times = new FrameTimes();
  readonly #stats: MutableRenderStats;
  /** `renderer.stats.generated`, written in place each Frame (M11 §11.7). */
  readonly generated: MutableGeneratedStats;
  #frames = 0;
  #seconds = 0;

  constructor(stats: MutableRenderStats) {
    this.#stats = stats;
    this.generated = { ...EMPTY_GENERATED_STATS };
    stats.generated = this.generated;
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
