/**
 * Stub `__toyart.renderInfo()` samples for the unit tests of the starters' `frame-budget` step
 * (`template_smoke_frame_budget_test.ts`, `template_smoke_frame_limits_test.ts`).
 *
 * @module
 */

import type { RenderPassReport } from "@toyart/engine";
import { noRenderPasses } from "../../packages/engine/src/profiling/render_pass_entries.ts";
import type {
  FrameBudgetPassRecord,
  FrameSample,
} from "../../apps/sandbox/e2e/frame_budget_passes.ts";

/** A sample whose scene and grass passes and one shadow map drew. */
export function sample(
  scene: number,
  grassTriangles: number,
  shadow = 10,
  outlineInShadow = 0,
): FrameSample {
  const report = noRenderPasses() as unknown as {
    passes: Record<string, { drawCalls: number; triangles: number; materials: number }>;
    shadowMaps: unknown[];
  };
  report.passes.scene = { drawCalls: scene, triangles: scene * 100, materials: 3 };
  report.passes.grass = { drawCalls: 2, triangles: grassTriangles, materials: 1 };
  report.shadowMaps.push({
    drawCalls: shadow,
    triangles: shadow * 100,
    materials: 1,
    tagged: outlineInShadow > 0 ? { outline: outlineInShadow } : {},
  });
  return {
    drawCalls: scene + 2 + shadow,
    triangles: scene * 100 + grassTriangles + shadow * 100,
    passes: report as unknown as RenderPassReport,
  };
}

/** A record of `template`'s start Level at `quality` whose peaks are both `item`. */
export function record(
  template: string,
  level: string,
  quality: "low" | "high",
  item: FrameSample,
): FrameBudgetPassRecord {
  return { app: template, level, quality, ...item, trianglePeak: item };
}
