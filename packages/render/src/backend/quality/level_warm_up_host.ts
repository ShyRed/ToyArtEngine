/**
 * The browser backend's {@link LevelWarmUpHost} (REN-41; M21 contract §9.1): binds the Level
 * warm-up steps to the backend's parts, so `browser_render_backend.ts` only creates it and runs
 * `runLevelWarmUp` from its prewarm.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { QualityLevel, QualitySettings } from "../../quality.ts";
import { currentLevelName } from "../level_view.ts";
import type { PostPipeline } from "../post/post_pipeline.ts";
import type { RenderCountersApi } from "../seams.ts";
import type { ShadowModeControl } from "../shadows/shadow_mode_control.ts";
import type { ThreeModule, WebGPURenderer } from "../three_types.ts";
import {
  type VisualMembers,
  visualMembersBeforeDraw,
  visualMembersIdle,
} from "../visual_members.ts";
import { advanceNodeFrame } from "../frame_advance.ts";
import {
  type AsyncPipelineOwner,
  buildsPipelinesAsync,
  createPipelinesAsync,
} from "./async_pipelines.ts";
import { PipelineBudgetCheck } from "./pipeline_count.ts";
import {
  disableFrustumCulling,
  type LevelWarmUpHost,
  type TraversableObject,
  warmUpRender,
} from "./warm_up.ts";

/** What the host reads of the backend. */
export interface LevelWarmUpDeps {
  readonly three: ThreeModule;
  readonly renderer: WebGPURenderer;
  readonly world: World;
  readonly scene: unknown;
  readonly counters: RenderCountersApi;
  readonly visual: VisualMembers;
  readonly shadows: ShadowModeControl;
  /** The pipeline in use (a Quality switch may replace it while the warm-up compiles). */
  readonly pipeline: () => PostPipeline;
  readonly settings: () => QualitySettings;
  readonly level: () => QualityLevel;
  /** Wall clock for the warm-up split (M23 §8.3), ms; CPU timing only, never a uniform. */
  readonly now: () => number;
}

/** Creates the host; one per backend (its budget check warns once per Level and Quality). */
export function createLevelWarmUpHost(deps: LevelWarmUpDeps): LevelWarmUpHost {
  const budget = new PipelineBudgetCheck();
  let compiled: PostPipeline | null = null;
  // M23 §8.3: the hidden Frames build their pipelines in parallel first (three 0.187 private).
  const asyncOwner = deps.renderer as unknown as AsyncPipelineOwner;
  return {
    beginExemption: () => deps.counters.beginQualitySwitch(),
    endExemption: () => deps.counters.endQualitySwitch(),
    visualsIdle: () => visualMembersIdle(deps.visual),
    prepareLevel() {
      deps.shadows.apply(deps.settings()); // a changed rig class rebuilds the shadow nodes here
      deps.visual.environment.invalidate();
    },
    compile() {
      compiled = deps.pipeline();
      return compiled.compile();
    },
    current: () => compiled === deps.pipeline(),
    disableFrustumCulling: () => disableFrustumCulling(deps.scene as TraversableObject),
    buildsPipelinesAsync: () => buildsPipelinesAsync(asyncOwner),
    prebuildHiddenFrames(frames) {
      return createPipelinesAsync(asyncOwner, () => this.renderHiddenFrames(frames))
        .then(() => {});
    },
    renderHiddenFrames(frames) {
      const pipeline = deps.pipeline();
      const visual = deps.visual;
      visual.impostors.setWarmUp(true); // every Impostor card draws, near or far
      visual.grass.setWarmUp(true); // both grass pipelines, with or without a field in range
      try {
        warmUpRender(deps.three, deps.renderer, {
          renderTo(target, width, height) {
            visualMembersBeforeDraw(visual); // environment regeneration and friends, as in play
            pipeline.renderTo(target, width, height);
          },
        }, frames);
      } finally {
        visual.impostors.setWarmUp(false);
        visual.grass.setWarmUp(false);
      }
    },
    presentFrame() {
      advanceNodeFrame(deps.renderer);
      visualMembersBeforeDraw(deps.visual);
      deps.pipeline().render();
    },
    gpuIdle: () =>
      deps.renderer.backend.device?.queue?.onSubmittedWorkDone().catch(() => {}) ??
        Promise.resolve(),
    pipelines: () => deps.counters.pipelines,
    markWarmedUp: () => deps.counters.markWarmedUp(),
    checkBudget(pipelines) {
      budget.check(
        currentLevelName(deps.world),
        deps.level(),
        pipelines,
        deps.settings().pipelineBudget,
      );
    },
    now: () => deps.now(),
  };
}
