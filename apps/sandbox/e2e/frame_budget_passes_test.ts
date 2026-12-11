/**
 * The per-pass part of the frame budget (PERF-17, M24 §4.3): the I3 sum check, the peak sample,
 * the breakdown and largest pass of a failure message, and `frame-budget-passes.json`.
 *
 * @module
 */

import { assertEquals, assertStringIncludes, assertThrows } from "@std/assert";
import type { RenderPassReport } from "@toyart/engine";
import {
  noRenderPasses,
  renderPassSums,
} from "../../../packages/engine/src/profiling/render_pass_entries.ts";
import {
  farCascadeError,
  FRAME_BUDGET_PASSES_FILE,
  frameBudgetPassRecord,
  type FrameSample,
  largestPass,
  passBreakdown,
  passSumError,
  peakSample,
  shadowOutlineError,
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

/** `sample` with the outline hulls drawing `outlineTriangles` triangles instead. */
function heavyOutline(scene: number, outline: number, shadow: number, outlineTriangles: number) {
  const base = sample(scene, outline, shadow);
  const report = base.passes as unknown as {
    passes: Record<string, { drawCalls: number; triangles: number; materials: number }>;
  };
  const before = report.passes.outline.triangles;
  report.passes.outline = { ...report.passes.outline, triangles: outlineTriangles };
  return { ...base, triangles: base.triangles - before + outlineTriangles };
}

Deno.test("the peaks are whole samples: most draw calls and most triangles", () => {
  const heavy = heavyOutline(100, 10, 50, 90_000);
  const many = sample(140, 12, 61);
  const { drawCallPeak, trianglePeak } = peakSample([heavy, many]);
  assertEquals(drawCallPeak, many);
  assertEquals(trianglePeak, heavy);
  assertEquals(passBreakdown(drawCallPeak.passes), "scene 140, shadow[0] 61, outline 12");
  assertEquals(largestPass(drawCallPeak.passes), "largest pass scene 140");
  assertEquals(largestPass(noRenderPasses()), "no pass drew");
  assertThrows(() => peakSample([]));
});

Deno.test("a triangle failure names the pass with the most triangles", () => {
  const heavy = heavyOutline(100, 10, 50, 90_000);
  assertEquals(largestPass(heavy.passes, "triangles"), "largest pass outline 90000 triangles");
  assertEquals(largestPass(heavy.passes), "largest pass scene 100");
});

Deno.test("a record's triangles are the sum of its passes, the triangle peak beside it", () => {
  const heavy = heavyOutline(100, 10, 50, 90_000);
  const many = sample(140, 12, 61);
  const record = frameBudgetPassRecord("lookGlade", "high", peakSample([heavy, many]));
  assertEquals(record.drawCalls, 213);
  assertEquals(record.triangles, renderPassSums(record.passes).triangles);
  assertEquals(record.trianglePeak.triangles, renderPassSums(heavy.passes).triangles);
});

Deno.test("writeFrameBudgetPasses writes the shard's cases into the report folder", async () => {
  const dir = await Deno.makeTempDir();
  try {
    const peak = sample(140, 12, 61);
    const record = frameBudgetPassRecord("lookGlade", "high", peakSample([peak]));
    await writeFrameBudgetPasses([record], dir);
    const file = JSON.parse(await Deno.readTextFile(`${dir}/${FRAME_BUDGET_PASSES_FILE}`));
    assertEquals(file.cases.length, 1);
    assertEquals(file.cases[0].level, "lookGlade");
    assertEquals(file.cases[0].passes.passes.scene.drawCalls, 140);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

/** `base` with shadow maps of these draw calls, `outline` the outline-tagged ones of each. */
function withShadowMaps(
  base: FrameSample,
  maps: readonly { readonly drawCalls: number; readonly outline?: number }[],
): FrameSample {
  const shadowMaps = maps.map((map) => ({
    drawCalls: map.drawCalls,
    triangles: map.drawCalls * 100,
    materials: 1,
    tagged: map.outline === undefined ? {} : { outline: map.outline },
  }));
  return { ...base, passes: { ...base.passes, shadowMaps } };
}

Deno.test("M23 §5.1: shadowOutlineError accepts an absent or zero outline tag, names a map with one", () => {
  const base = sample(140, 12, 61);
  assertEquals(shadowOutlineError(base), null, "outline: 0");
  assertEquals(shadowOutlineError(withShadowMaps(base, [{ drawCalls: 61 }])), null, "absent");
  const message = shadowOutlineError(
    withShadowMaps(base, [{ drawCalls: 61 }, { drawCalls: 40, outline: 3 }]),
  );
  assertStringIncludes(message ?? "", "shadow[1] 3");
});

Deno.test("M23 §5.2: farCascadeError wants the last cascade below the first", () => {
  const base = sample(140, 12, 61);
  assertEquals(farCascadeError(withShadowMaps(base, [{ drawCalls: 65 }, { drawCalls: 40 }])), null);
  assertStringIncludes(
    farCascadeError(withShadowMaps(base, [{ drawCalls: 65 }, { drawCalls: 146 }])) ?? "",
    "far cascade drew 146 calls, the near one 65",
  );
  assertStringIncludes(farCascadeError(base) ?? "", "1 shadow maps");
});

Deno.test("M23: a record names its app outside the sandbox only", () => {
  const peak = peakSample([sample(140, 12, 61)]);
  assertEquals(frameBudgetPassRecord("lookGlade", "high", peak).app, undefined);
  assertEquals(frameBudgetPassRecord("lookGlade", "high", peak, "sandbox").app, undefined);
  assertEquals(frameBudgetPassRecord("tabletop", "low", peak, "demo").app, "demo");
});
