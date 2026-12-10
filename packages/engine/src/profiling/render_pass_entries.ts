/**
 * Readings of the Render Pass Report (PERF-17, M24 contract §4.3) shared by the F3 overlay,
 * `__toyart.renderInfo()`, `game.profiler.report()` and the frame-budget e2e: a JSON-safe copy,
 * the all-zero report of a Game without a renderer, and the passes as a list, largest first.
 *
 * @module
 */

import type { RenderPassName, RenderPassReport, RenderPassStats } from "@toyart/render";

/** Every pass name, in report order. */
const PASS_NAMES: readonly RenderPassName[] = [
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

/** One pass or shadow map of a report, named for display (`shadow[0]` for the first shadow map). */
export interface RenderPassEntry extends RenderPassStats {
  readonly name: string;
}

/** A new report with every pass at 0 and no shadow maps (headless Games). */
export function noRenderPasses(): RenderPassReport {
  const passes = {} as Record<RenderPassName, RenderPassStats>;
  for (const name of PASS_NAMES) passes[name] = { drawCalls: 0, triangles: 0, materials: 0 };
  return { passes, shadowMaps: [] };
}

/** A deep copy of `report` that later Frames do not change (the renderer writes its report in place). */
export function copyRenderPassReport(report: RenderPassReport): RenderPassReport {
  const passes = {} as Record<RenderPassName, RenderPassStats>;
  for (const name of PASS_NAMES) {
    const pass = report.passes[name];
    passes[name] = {
      drawCalls: pass?.drawCalls ?? 0,
      triangles: pass?.triangles ?? 0,
      materials: pass?.materials ?? 0,
    };
  }
  return {
    passes,
    shadowMaps: report.shadowMaps.map((shadow) => ({
      drawCalls: shadow.drawCalls,
      triangles: shadow.triangles,
      materials: shadow.materials,
      tagged: { ...shadow.tagged },
    })),
  };
}

/**
 * The passes and shadow maps with draw calls above 0, largest first (ties in report order), the
 * shadow maps named `shadow[i]`.
 */
export function renderPassEntries(report: RenderPassReport): RenderPassEntry[] {
  const entries: RenderPassEntry[] = [];
  for (const name of PASS_NAMES) {
    const pass = report.passes[name];
    if (pass !== undefined && pass.drawCalls > 0) entries.push({ name, ...statsOf(pass) });
  }
  report.shadowMaps.forEach((shadow, index) => {
    if (shadow.drawCalls > 0) entries.push({ name: `shadow[${index}]`, ...statsOf(shadow) });
  });
  return entries.sort((a, b) => b.drawCalls - a.drawCalls); // stable: ties keep report order
}

/** Draw calls and triangles summed over every pass and shadow map (equal to the totals, I3). */
export function renderPassSums(report: RenderPassReport): {
  readonly drawCalls: number;
  readonly triangles: number;
} {
  let drawCalls = 0;
  let triangles = 0;
  for (const name of PASS_NAMES) {
    drawCalls += report.passes[name]?.drawCalls ?? 0;
    triangles += report.passes[name]?.triangles ?? 0;
  }
  for (const shadow of report.shadowMaps) {
    drawCalls += shadow.drawCalls;
    triangles += shadow.triangles;
  }
  return { drawCalls, triangles };
}

/** `scene 140, shadow[0] 61, outline 12` (draw calls, largest first), or `none`. */
export function formatRenderPasses(report: RenderPassReport, separator = ", "): string {
  const entries = renderPassEntries(report);
  if (entries.length === 0) return "none";
  return entries.map((entry) => `${entry.name} ${entry.drawCalls}`).join(separator);
}

function statsOf(stats: RenderPassStats): RenderPassStats {
  return { drawCalls: stats.drawCalls, triangles: stats.triangles, materials: stats.materials };
}
