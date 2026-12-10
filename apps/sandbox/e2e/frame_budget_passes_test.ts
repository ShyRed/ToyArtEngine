/**
 * The per-pass part of the frame budget (PERF-17, M24 §4.3): the I3 sum check, the peak sample,
 * the breakdown and largest pass of a failure message, and `frame-budget-passes.json`.
 *
 * @module
 */

import { assertEquals, assertStringIncludes, assertThrows } from "@std/assert";
import type { RenderPassReport } from "@toyart/engine";
import { noRenderPasses } from "../../../packages/engine/src/profiling/render_pass_entries.ts";
import {
  FRAME_BUDGET_PASSES_FILE,
  type FrameSample,
  largestPass,
  passBreakdown,
  passSumError,
  peakSample,
  writeFrameBudgetPasses,
} from "./frame_budget_passes.ts";

/** A sample whose scene, outline and one shadow map drew. */
function sample(scene: number, outline: number, shadow: number): FrameSample {
  const passes = noRenderPasses() as unknown as {
    passes: Record<string, { drawCalls: number; triangles: number; materials: number }>;
    shadowMaps: unknown[];
  };
  passes.passes.scene = { drawCalls: scene, triangles: scene * 100, materials: 3 };
  passes.passes.outline = { drawCalls: outline, triangles: outline * 100, materials: 1 };
  passes.shadowMaps.push({
    drawCalls: shadow,
    triangles: shadow * 100,
    materials: 1,
    tagged: { outline: 0, impostor: 0, grass: 0, decal: 0 },
  });
  const drawCalls = scene + outline + shadow;
  return {
    drawCalls,
    triangles: drawCalls * 100,
    passes: passes as unknown as RenderPassReport,
  };
}

Deno.test("passSumError: null when the passes sum to the totals, the difference otherwise (I3)", () => {
  const good = sample(140, 12, 61);
  assertEquals(passSumError(good), null);
  const message = passSumError({ ...good, drawCalls: good.drawCalls + 1 });
  assertStringIncludes(message ?? "", "sum to 213 draw calls");
  assertStringIncludes(message ?? "", "drew 214");
});

Deno.test("the peak keeps the most draw calls' breakdown and the highest triangles", () => {
  const few = { ...sample(100, 10, 50), triangles: 99_999 };
  const many = sample(140, 12, 61);
  const peak = peakSample([few, many]);
  assertEquals(peak.drawCalls, 213);
  assertEquals(peak.triangles, 99_999);
  assertEquals(peak.passes, many.passes);
  assertEquals(passBreakdown(peak.passes), "scene 140, shadow[0] 61, outline 12");
  assertEquals(largestPass(peak.passes), "largest pass scene 140");
  assertEquals(largestPass(noRenderPasses()), "no pass drew");
  assertThrows(() => peakSample([]));
});

Deno.test("writeFrameBudgetPasses writes the shard's cases into the report folder", async () => {
  const dir = await Deno.makeTempDir();
  try {
    const peak = sample(140, 12, 61);
    await writeFrameBudgetPasses([{ level: "lookGlade", quality: "high", ...peak }], dir);
    const file = JSON.parse(await Deno.readTextFile(`${dir}/${FRAME_BUDGET_PASSES_FILE}`));
    assertEquals(file.cases.length, 1);
    assertEquals(file.cases[0].level, "lookGlade");
    assertEquals(file.cases[0].passes.passes.scene.drawCalls, 140);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
