import { assertEquals } from "@std/assert";
import { QUALITY_LEVELS } from "../quality.ts";
import { effectiveAntialias, postStages } from "./post_params.ts";

Deno.test("effectiveAntialias: FXAA on low; SMAA for medium on WebGL2 (M21 §3.2)", () => {
  assertEquals(effectiveAntialias("low", "webgpu"), "fxaa");
  assertEquals(effectiveAntialias("low", "webgl2"), "fxaa");
  assertEquals(effectiveAntialias("medium", "webgpu"), "msaa4");
  assertEquals(effectiveAntialias("medium", "webgl2"), "smaa");
  assertEquals(effectiveAntialias("high", "webgl2"), "msaa4");
  assertEquals(effectiveAntialias("ultra", "webgl2"), "msaa4");
});

Deno.test("effectiveAntialias: every msaa4 level gets SMAA when the scene pass cannot multisample", () => {
  for (const level of QUALITY_LEVELS) {
    const expected = level === "low" ? "fxaa" : "smaa";
    assertEquals(effectiveAntialias(level, "webgpu", false), expected, level);
  }
});

Deno.test("postStages: the antialias stage is none exactly when the scene pass multisamples", () => {
  for (const backend of ["webgpu", "webgl2"] as const) {
    for (const level of QUALITY_LEVELS) {
      const stages = postStages(level, backend);
      assertEquals(stages.antialias === "none", stages.samples === 4, `${level} ${backend}`);
    }
  }
  assertEquals(postStages("medium", "webgl2").antialias, "smaa");
  assertEquals(postStages("high", "webgpu", false).antialias, "smaa");
});

Deno.test("postStages: god rays on high/ultra, contact shadows on ultra only (M21 §6.2, §8.2)", () => {
  assertEquals(QUALITY_LEVELS.map((level) => postStages(level, "webgpu").godRayResolution), [
    0,
    0,
    0.5,
    1,
  ]);
  assertEquals(QUALITY_LEVELS.map((level) => postStages(level, "webgpu").contactShadows), [
    false,
    false,
    false,
    true,
  ]);
});
