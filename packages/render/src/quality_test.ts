import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import {
  AUTO_QUALITY_LEVELS,
  QUALITY_LEVELS,
  type QualityLevel,
  qualitySettings,
} from "./quality.ts";

Deno.test("QUALITY_LEVELS lists low, medium, high, ultra; AUTO_QUALITY_LEVELS omits ultra", () => {
  assertEquals(QUALITY_LEVELS, ["low", "medium", "high", "ultra"]);
  assertEquals(AUTO_QUALITY_LEVELS, ["low", "medium", "high"]);
});

Deno.test("qualitySettings: the §8.4 table exactly", () => {
  const row = (key: keyof ReturnType<typeof qualitySettings>) =>
    AUTO_QUALITY_LEVELS.map((level) => qualitySettings(level)[key]);
  assertEquals(row("pixelRatioCap"), [1, 1.5, 2]);
  assertEquals(row("antialias"), ["fxaa", "msaa4", "msaa4"]);
  assertEquals(row("shadowMapSize"), [0, 1024, 2048]);
  assertEquals(row("maxLocalLights"), [1, 4, 8]);
  assertEquals(row("maxSpotLights"), [0, 1, 2]);
  assertEquals(row("ao"), ["off", "gtao8", "gtao16"]);
  assertEquals(row("bloomResolution"), [0, 0.25, 0.5]);
  assertEquals(row("dof"), ["lite", "medium", "high"]);
  assertEquals(row("edgePass"), [false, false, true]);
  assertEquals(row("outlineRoles"), ["limited", "all", "all"]);
  assertEquals(row("materialClass"), ["lite", "full", "full"]);
  assertEquals(row("skyCloudOctaves"), [1, 2, 3]);
  assertEquals(row("particleMultiplier"), [0.5, 0.75, 1]);
  assertEquals(row("particleCapacity"), [1024, 2048, 4096]);
  assertEquals(row("scatterDensity"), [1 / 6, 0.5, 1]);
  assertEquals(row("drawDistanceScale"), [0.6, 0.8, 1]);
});

Deno.test("qualitySettings: decorDensity (M11 §11.4) is 0.25 / 0.6 / 1; tufts keep scatterDensity", () => {
  const row = (key: "decorDensity" | "scatterDensity") =>
    AUTO_QUALITY_LEVELS.map((level) => qualitySettings(level)[key]);
  assertEquals(row("decorDensity"), [0.25, 0.6, 1]);
  assertEquals(row("scatterDensity"), [1 / 6, 0.5, 1], "M03 values unchanged (Visual Baselines)");
});

Deno.test("qualitySettings: the returned settings are frozen and shared", () => {
  const high = qualitySettings("high");
  assertEquals(Object.isFrozen(high), true);
  assertEquals(qualitySettings("high") === high, true);
});

Deno.test("qualitySettings: the M21 §3.2 rows, ultra included", () => {
  const row = (key: keyof ReturnType<typeof qualitySettings>) =>
    QUALITY_LEVELS.map((level) => qualitySettings(level)[key]);
  const MIB = 1024 * 1024;
  assertEquals(row("antialias"), ["fxaa", "msaa4", "msaa4", "msaa4"]);
  assertEquals(row("environmentMapSize"), [64, 128, 256, 256]);
  assertEquals(row("environmentReflections"), ["single", "full", "full", "full"]);
  assertEquals(row("lightShafts"), ["cards", "cards", "godRays", "godRays"]);
  assertEquals(row("godRayResolution"), [0, 0, 0.5, 1]);
  assertEquals(row("shadowCascades"), [0, 2, 2, 2]);
  assertEquals(row("shadowFilter"), ["pcf", "pcf", "pcf", "pcss"]);
  assertEquals(row("shadowFarCasterTexels"), [0, 6, 8, 6], "M23 §5.2 (TUNED)");
  assertEquals(row("contactShadows"), [false, false, false, true]);
  assertEquals(row("aoResolution"), [0, 0.5, 0.5, 1]);
  assertEquals(row("textureBakeSize"), [256, 512, 512, 1024]);
  assertEquals(row("textureBakeGpuBytes"), [16 * MIB, 32 * MIB, 48 * MIB, 96 * MIB]);
  assertEquals(row("grassBlades"), [20_000, 60_000, 150_000, 300_000]);
  assertEquals(row("grassBladeRangeM"), [18, 28, 40, 55]);
  assertEquals(row("impostorDistanceM"), [20, 28, 35, 50]);
  assertEquals(row("impostorViewSize"), [64, 96, 128, 192]);
  assertEquals(row("figureDetail"), [0, 1, 2, 3]);
  assertEquals(row("figureTriangles"), [1_500, 2_500, 4_000, 6_000]);
  assertEquals(row("pipelineBudget"), [64, 96, 128, 160]);
  assertEquals(row("shadowMapSize"), [0, 1024, 2048, 2048]);
  assertEquals(row("bloomResolution"), [0, 0.25, 0.5, 0.5]);
  assertEquals(row("particleCapacity"), [1024, 2048, 4096, 4096]);
  assertEquals(row("drawDistanceScale"), [0.6, 0.8, 1, 1.25]);
  assertEquals(row("animationLodScale"), [0.5, 0.75, 1, 1.25]);
});

Deno.test("qualitySettings: ultra keeps every other field as high", () => {
  const changed = new Set([
    "drawDistanceScale",
    "animationLodScale",
    "godRayResolution",
    "shadowFilter",
    "shadowFarCasterTexels",
    "contactShadows",
    "aoResolution",
    "textureBakeSize",
    "textureBakeGpuBytes",
    "grassBlades",
    "grassBladeRangeM",
    "impostorDistanceM",
    "impostorViewSize",
    "figureDetail",
    "figureTriangles",
    "pipelineBudget",
  ]);
  const high = qualitySettings("high") as unknown as Record<string, unknown>;
  const ultra = qualitySettings("ultra") as unknown as Record<string, unknown>;
  assertEquals(Object.keys(ultra).sort(), Object.keys(high).sort());
  for (const key of Object.keys(high)) {
    if (!changed.has(key)) assertEquals(ultra[key], high[key], key);
  }
});

Deno.test("qualitySettings: an unknown level throws TAE2009", () => {
  const error = assertThrows(() => qualitySettings("extreme" as QualityLevel));
  assert(isToyArtError(error, "TAE2009"));
});
