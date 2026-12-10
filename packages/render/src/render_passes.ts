/**
 * The per-pass draw report (PERF-17, M24 contract §4.1): draw calls, triangles and materials per
 * render pass and per shadow map, as `RenderStats.passes`. Three-free types plus the all-zero
 * report the stats start with; the counter that fills it lives in `backend/passes/`.
 *
 * @module
 */

/** The render passes draws are attributed to (M24 §4.2). */
export type RenderPassName =
  | "scene"
  | "outline"
  | "impostor"
  | "grass"
  | "decal"
  | "environment"
  | "post"
  | "debug"
  | "bake"
  | "other";

/** The passes `tagRenderPass` can mark an object with (internal alias of the §4.1 union). */
export type RenderPassTag = "outline" | "impostor" | "grass" | "decal";

/** Draw counts of one pass or shadow map in one Frame. */
export interface RenderPassStats {
  readonly drawCalls: number;
  readonly triangles: number;
  /** Distinct materials drawn in this pass this Frame. */
  readonly materials: number;
}

/** One shadow-map render of a Frame, with its draws of tagged objects. */
export type ShadowMapPassStats = RenderPassStats & {
  /** Draw calls in this shadow map whose object carries a tag, e.g. `{ outline: 12 }`. */
  readonly tagged: Readonly<Partial<Record<RenderPassTag, number>>>;
};

/** The Render Pass Report of one worked Frame (`RenderStats.passes`). */
export interface RenderPassReport {
  /** Draws outside shadow maps, by pass. */
  readonly passes: Readonly<Record<RenderPassName, RenderPassStats>>;
  /** One entry per shadow-map render this Frame, in render order (two CSM cascades today). */
  readonly shadowMaps: readonly ShadowMapPassStats[];
}

/** Every pass name, in report order. */
export const RENDER_PASS_NAMES: readonly RenderPassName[] = [
  "scene",
  "outline",
  "impostor",
  "grass",
  "decal",
  "environment",
  "post",
  "debug",
  "bake",
  "other",
];

/** A new report with every pass at 0 and no shadow maps (headless Games, before the first Frame). */
export function emptyRenderPassReport(): RenderPassReport {
  const passes = {} as Record<RenderPassName, RenderPassStats>;
  for (const name of RENDER_PASS_NAMES) passes[name] = { drawCalls: 0, triangles: 0, materials: 0 };
  return { passes, shadowMaps: [] };
}
