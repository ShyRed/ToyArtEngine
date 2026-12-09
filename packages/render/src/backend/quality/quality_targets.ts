/**
 * What a Quality switch drives in the browser backend (M03 contract §8.5): the backend's settings
 * (step 2), a new post pipeline (step 3), the warm-up render (step 5) and the swap with the pixel
 * ratio cap (step 6). The sequence itself lives in `quality_controller.ts`.
 *
 * @module
 */

import { type QualityLevel, qualitySettings } from "../../quality.ts";
import type { PostPipeline } from "../post/post_pipeline.ts";
import type { RenderCountersApi } from "../seams.ts";
import type { ThreeModule, WebGPURenderer } from "../three_types.ts";
import type { QualityTargets } from "./quality_controller.ts";
import { warmUpRender } from "./warm_up.ts";

/** The backend members the targets read and write. */
export interface QualityTargetsInput {
  readonly three: ThreeModule;
  readonly renderer: WebGPURenderer;
  readonly counters:
    & Pick<RenderCountersApi, "beginQualitySwitch" | "endQualitySwitch">
    & Partial<Pick<RenderCountersApi, "markWarmedUp">>;
  /** Holds the pipeline in use. */
  readonly backend: { pipeline: PostPipeline };
  readonly buildPipeline: (level: QualityLevel) => PostPipeline;
  /** Step 2: everything of the level except the pixel ratio. */
  readonly apply: (level: QualityLevel) => void;
  /**
   * Step 6: the pixel ratio cap of the level now shown. The backend applies it to the drawing
   * buffer and keeps it for later resizes, so a resize during the switch keeps the old cap.
   */
  readonly showPixelRatioCap: (cap: number) => void;
  /**
   * After the swap: the first Frames on the canvas build the new pipeline's final quad in the
   * canvas context, and that build sets up its effect nodes again, which rebuild their own quads
   * once (three 0.187). The backend keeps the guard exemption open over those Frames.
   */
  readonly afterSwap: () => void;
}

/** The {@link QualityTargets} of the browser backend. */
export function createQualityTargets(input: QualityTargetsInput): QualityTargets<PostPipeline> {
  return {
    counters: input.counters,
    get current() {
      return input.backend.pipeline;
    },
    applySettings: input.apply,
    buildPipeline: input.buildPipeline,
    warmUp: (pipeline) => {
      warmUpRender(input.three, input.renderer, pipeline);
      input.counters.markWarmedUp?.(); // M21 §9.2: a Quality switch is a warm-up too
    },
    swap: (pipeline, level) => {
      // Resizing clears the canvas bitmap, so it happens only now, together with the swap.
      input.showPixelRatioCap(qualitySettings(level).pixelRatioCap);
      const previous = input.backend.pipeline;
      input.backend.pipeline = pipeline;
      if (previous !== pipeline) previous.dispose();
      input.afterSwap();
    },
  };
}
