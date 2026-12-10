/**
 * Runtime Quality switches and Adaptive Quality (M03 contract §8.5; M18 §8.3, which replaces the
 * M03 §8.7 step-down monitor). `request(level)` (renderer.setQuality, Adaptive Quality) applies at the next Frame boundary, in `render.quality`:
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
import { QUALITY_LEVELS, type QualityLevel, qualitySettings } from "../../quality.ts";
import { renderErrors } from "../../render_errors.ts";
import type { QualityControllerApi, RenderCountersApi } from "../seams.ts";
import {
  type AdaptiveFrameSample,
  AdaptiveQuality,
  type AdaptiveQualityMemory,
} from "./adaptive_quality.ts";
import { qualityStepErrors } from "./quality_step_errors.ts";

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
  /** Adaptive Quality is active (renderer.autoQuality). */
  autoQuality: boolean;
  /** False while the page is hidden (Adaptive Quality ignores those Frames). */
  pageVisible = true;
  /** Since M21 (§16): true while the render clock is frozen (Adaptive Quality off). */
  frozen = false;
  readonly #targets: QualityTargets<P>;
  readonly #adaptive: AdaptiveQuality;
  #level: QualityLevel;
  #switching = false;
  #pending: Pending | null = null;
  #completed = 0;
  #idleWaiters: (() => void)[] = [];

  /** `memory` keeps Adaptive Quality's once-per-Game steps across backends (device loss). */
  constructor(
    targets: QualityTargets<P>,
    level: QualityLevel,
    autoQuality: boolean,
    memory?: AdaptiveQualityMemory,
  ) {
    this.#targets = targets;
    this.#level = level;
    this.autoQuality = autoQuality;
    this.#adaptive = new AdaptiveQuality(level, memory);
  }

  /**
   * True while Adaptive Quality is active and could still step up: the backend resolves GPU
   * timestamps then (M18 §5.3).
   */
  get probing(): boolean {
    return this.autoQuality && this.pageVisible && !this.frozen && this.#adaptive.probing;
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

  /** Switch requests settled (applied, superseded no-ops and failures) since creation (M24 §3.4). */
  get completed(): number {
    return this.#completed;
  }

  /**
   * Since M24 (§3.4 `quality-switch`): resolves once no switch waits or runs ({@link busy} false).
   * A pending switch starts on the next Frame boundary, so this waits for Frames to be drawn.
   */
  whenIdle(): Promise<void> {
    if (!this.busy) return Promise.resolve();
    return new Promise((resolve) => this.#idleWaiters.push(resolve));
  }

  /** Wakes {@link whenIdle} waiters once nothing waits or runs. */
  #notifyIdle(): void {
    if (this.busy || this.#idleWaiters.length === 0) return;
    const waiters = this.#idleWaiters;
    this.#idleWaiters = [];
    for (const resolve of waiters) resolve();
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

  /** `render.quality`, each Frame: starts a pending switch and feeds Adaptive Quality. */
  frame(sample: Readonly<AdaptiveFrameSample>): void {
    if (!this.#switching && this.#pending !== null) {
      const pending = this.#pending;
      this.#pending = null;
      void this.#run(pending).finally(() => {
        this.#completed++;
        this.#notifyIdle();
      });
      return;
    }
    if (this.#switching) return;
    const adaptive = this.#adaptive;
    const step = adaptive.frame(sample, this.autoQuality && this.pageVisible && !this.frozen);
    if (step === null) return;
    if (QUALITY_LEVELS.indexOf(step) < QUALITY_LEVELS.indexOf(adaptive.level)) {
      log.warn(
        renderErrors.qualityStepDown({
          from: this.#level,
          to: step,
          meanFrameMs: adaptive.lastMeanMs,
        }),
      );
    } else {
      const message = qualityStepErrors.qualityStepUp({
        from: this.#level,
        to: step,
        gpuMs: adaptive.lastGpuMs,
      });
      log.info(message.message, { code: message.code }); // TAE2020 is an info message (§18)
    }
    this.request(step).catch(() => {}); // a failure is logged as TAE2008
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
      this.#adaptive.restart(level);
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
