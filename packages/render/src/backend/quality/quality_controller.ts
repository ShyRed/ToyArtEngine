/**
 * Runtime Quality switches and the step-down monitor (M03 contract §8.5, §8.7). `request(level)`
 * (renderer.setQuality, the monitor) applies at the next Frame boundary, in `render.quality`:
 *
 * 1. Mark `switching` and open the recompile-guard exemption; `render.draw` keeps the last Frame.
 * 2. Apply the level's settings except the pixel ratio (shadow map, light pool, particle capacity,
 *    tuft density, material class, sky octaves, hull roles); the canvas is not resized yet.
 * 3. Build the new `RenderPipeline`.
 * 4. `await scenePass.compileAsync(renderer)` on the new pipeline's scene pass.
 * 5. Render the new pipeline once off screen (warm-up).
 * 6. Apply the pixel ratio, swap the pipeline in (the old one is disposed), close the exemption,
 *    clear `switching`, resolve.
 *
 * A compile failure logs TAE2008, restores the previous level's settings and rejects. A newer
 * request supersedes a pending one (whose promise then settles with the newer). The same sequence
 * runs for an instant `camera.projection` change ({@link QualityController.rebuild}); `prewarm`
 * runs steps 4–5 with the current pipeline.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { type QualityLevel, qualitySettings } from "../../quality.ts";
import { renderErrors } from "../../render_errors.ts";
import type { QualityControllerApi, RenderCountersApi } from "../seams.ts";
import { AutoQualityMonitor } from "./auto_quality.ts";

/** A pipeline as the controller sees it. */
export interface SwitchPipeline {
  compile(): Promise<void>;
  dispose(): void;
}

/** What a switch drives (the backend implements it; tests fake it). */
export interface QualityTargets<P extends SwitchPipeline = SwitchPipeline> {
  readonly counters: Pick<RenderCountersApi, "beginQualitySwitch" | "endQualitySwitch">;
  /** The pipeline in use. */
  readonly current: P;
  /** Step 2: everything of the level except the pixel ratio. */
  applySettings(level: QualityLevel): void;
  /** Step 3. */
  buildPipeline(level: QualityLevel): P;
  /** Step 5: one off-screen render of `pipeline`. */
  warmUp(pipeline: P): void;
  /** Step 6: apply the level's pixel ratio cap and make `pipeline` current (dispose the old one). */
  swap(pipeline: P, level: QualityLevel): void;
}

interface Pending {
  readonly level: QualityLevel;
  readonly force: boolean;
  readonly waiters: { resolve(): void; reject(error: unknown): void }[];
}

const log = getLogger("render");

/** The Quality controller of one backend (see the module doc). */
export class QualityController<P extends SwitchPipeline = SwitchPipeline>
  implements QualityControllerApi {
  /** The step-down monitor is active (renderer.autoQuality). */
  autoQuality: boolean;
  /** False while the page is hidden (the monitor ignores those Frames). */
  pageVisible = true;
  readonly #targets: QualityTargets<P>;
  readonly #monitor: AutoQualityMonitor;
  #level: QualityLevel;
  #switching = false;
  #pending: Pending | null = null;

  constructor(targets: QualityTargets<P>, level: QualityLevel, autoQuality: boolean) {
    this.#targets = targets;
    this.#level = level;
    this.autoQuality = autoQuality;
    this.#monitor = new AutoQualityMonitor(level);
  }

  get level(): QualityLevel {
    return this.#level;
  }

  /** True from the Frame a switch starts until its new pipeline is shown. */
  get switching(): boolean {
    return this.#switching;
  }

  /** True while a switch is waiting for the next Frame boundary or running. */
  get busy(): boolean {
    return this.#switching || this.#pending !== null;
  }

  /**
   * Switch at the next Frame boundary. Unknown level: TAE2009 (thrown). Same level with nothing
   * pending: resolves at once.
   */
  request(level: QualityLevel): Promise<void> {
    qualitySettings(level); // TAE2009
    if (level === this.#level && !this.busy) return Promise.resolve();
    return this.#enqueue(level, false);
  }

  /** The switch sequence for the current level (an instant `camera.projection` change, §4.1). */
  rebuild(): Promise<void> {
    return this.#enqueue(this.#level, true);
  }

  /** Steps 4–5 with the current pipeline inside the guard exemption (after a Level load, §11.4). */
  async prewarm(): Promise<void> {
    const { counters } = this.#targets;
    counters.beginQualitySwitch();
    try {
      const pipeline = this.#targets.current;
      await pipeline.compile();
      if (pipeline === this.#targets.current) this.#targets.warmUp(pipeline);
    } finally {
      counters.endQualitySwitch();
    }
  }

  /** `render.quality`, each Frame: starts a pending switch and feeds the step-down monitor. */
  frame(frameMs: number): void {
    if (!this.#switching && this.#pending !== null) {
      const pending = this.#pending;
      this.#pending = null;
      void this.#run(pending);
      return;
    }
    if (this.#switching) return;
    const step = this.#monitor.frame(frameMs, this.autoQuality && this.pageVisible);
    if (step !== null) {
      log.warn(
        renderErrors.qualityStepDown({
          from: this.#level,
          to: step,
          meanFrameMs: this.#monitor.lastMeanMs,
        }),
      );
      this.request(step).catch(() => {}); // a failure is logged as TAE2008
    }
  }

  #enqueue(level: QualityLevel, force: boolean): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const waiters = this.#pending?.waiters ?? [];
      waiters.push({ resolve, reject });
      this.#pending = { level, force: force || (this.#pending?.force ?? false), waiters };
    });
  }

  async #run(pending: Pending): Promise<void> {
    const previous = this.#level;
    const level = pending.level;
    if (level === previous && !pending.force) {
      for (const waiter of pending.waiters) waiter.resolve();
      return;
    }
    const targets = this.#targets;
    this.#switching = true; // step 1
    targets.counters.beginQualitySwitch();
    let pipeline: P | null = null;
    try {
      targets.applySettings(level); // step 2
      pipeline = targets.buildPipeline(level); // step 3
      await pipeline.compile(); // step 4
      targets.warmUp(pipeline); // step 5
      targets.swap(pipeline, level); // step 6
      this.#level = level;
      this.#monitor.restart(level);
    } catch (cause) {
      const error = renderErrors.qualitySwitchFailed({
        level,
        previous,
        reason: cause instanceof Error ? cause.message : String(cause),
      });
      log.error(error);
      pipeline?.dispose();
      try {
        targets.applySettings(previous);
      } catch {
        // Nothing more to restore; the previous pipeline is still current.
      }
      for (const waiter of pending.waiters) waiter.reject(error);
      return;
    } finally {
      targets.counters.endQualitySwitch();
      this.#switching = false;
    }
    for (const waiter of pending.waiters) waiter.resolve();
  }
}
