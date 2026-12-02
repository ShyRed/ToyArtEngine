import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { QUALITY_LEVELS, type QualityLevel, qualitySettings } from "./quality.ts";

Deno.test("QUALITY_LEVELS lists low, medium, high", () => {
  assertEquals(QUALITY_LEVELS, ["low", "medium", "high"]);
});

Deno.test("qualitySettings: the §8.4 table exactly", () => {
  const row = (key: keyof ReturnType<typeof qualitySettings>) =>
    QUALITY_LEVELS.map((level) => qualitySettings(level)[key]);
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
    QUALITY_LEVELS.map((level) => qualitySettings(level)[key]);
  assertEquals(row("decorDensity"), [0.25, 0.6, 1]);
  assertEquals(row("scatterDensity"), [1 / 6, 0.5, 1], "M03 values unchanged (Visual Baselines)");
});

Deno.test("qualitySettings: the returned settings are frozen and shared", () => {
  const high = qualitySettings("high");
  assertEquals(Object.isFrozen(high), true);
  assertEquals(qualitySettings("high") === high, true);
});

Deno.test("qualitySettings: an unknown level throws TAE2009", () => {
  const error = assertThrows(() => qualitySettings("ultra" as QualityLevel));
  assert(isToyArtError(error, "TAE2009"));
});
