/**
 * The Render Pass Report readings (PERF-17, M24 §4.3) and `game.profiler.report().renderPasses`.
 *
 * @module
 */

import { assertEquals, assertNotStrictEquals } from "@std/assert";
import { createSimulation } from "@toyart/core";
import type { RenderPassReport, RenderPassStats } from "@toyart/render";
import { createGameProfiler } from "./game_profiler.ts";
import {
  copyRenderPassReport,
  formatRenderPasses,
  noRenderPasses,
  renderPassEntries,
  renderPassSums,
} from "./render_pass_entries.ts";

function stats(drawCalls: number, triangles = drawCalls * 10): RenderPassStats {
  return { drawCalls, triangles, materials: 1 };
}

/** A mutable report, as the renderer writes its own in place. */
interface LiveReport {
  passes: Record<string, RenderPassStats>;
  shadowMaps: (RenderPassStats & { tagged: Record<string, number> })[];
}

function liveReport(): RenderPassReport {
  const report = noRenderPasses() as unknown as LiveReport;
  report.passes.scene = stats(140);
  report.passes.outline = stats(12);
  report.passes.post = stats(3);
  report.shadowMaps.push(
    { ...stats(61), tagged: { outline: 0, impostor: 0, grass: 0, decal: 0 } },
    { ...stats(12), tagged: { outline: 2, impostor: 0, grass: 0, decal: 0 } },
  );
  return report as unknown as RenderPassReport;
}

Deno.test("entries: passes and shadow maps with draws, largest first, ties in report order", () => {
  const report = liveReport();
  assertEquals(renderPassEntries(report).map((entry) => [entry.name, entry.drawCalls]), [
    ["scene", 140],
    ["shadow[0]", 61],
    ["outline", 12],
    ["shadow[1]", 12],
    ["post", 3],
  ]);
  assertEquals(
    formatRenderPasses(report),
    "scene 140, shadow[0] 61, outline 12, shadow[1] 12, post 3",
  );
  assertEquals(formatRenderPasses(noRenderPasses()), "none");
  assertEquals(renderPassSums(report), { drawCalls: 228, triangles: 2280 });
});

Deno.test("a copy is JSON-safe and does not follow later writes to the live report", () => {
  const report = liveReport();
  const copy = copyRenderPassReport(report);
  assertEquals(copy, report);
  assertEquals(JSON.parse(JSON.stringify(copy)), copy);
  const live = report as unknown as LiveReport;
  live.passes.scene = stats(1);
  live.shadowMaps[1].tagged.outline = 9;
  assertEquals(copy.passes.scene.drawCalls, 140);
  assertEquals(copy.shadowMaps[1].tagged.outline, 2);
  assertNotStrictEquals(copy.shadowMaps, report.shadowMaps);
});

Deno.test("game.profiler.report(): renderPasses is a copy of the renderer's report, null headless", () => {
  const simulation = createSimulation();
  const headless = createGameProfiler(simulation.profiler);
  assertEquals(headless.report().renderPasses, null);
  const passes = liveReport();
  const browser = createGameProfiler(simulation.profiler, { stats: { passes } });
  const report = browser.report();
  assertEquals(report.renderPasses, passes);
  assertNotStrictEquals(report.renderPasses, passes);
  assertEquals(typeof report.simulationMs.mean, "number", "the profile window is still there");
});
