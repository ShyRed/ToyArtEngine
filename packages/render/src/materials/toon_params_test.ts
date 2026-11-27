import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { dioramaStyleFixture } from "../../testdata/diorama_style_fixture.ts";
import { toonParamsFromStyle, toonSurfaceFromStyle } from "./toon_params.ts";

Deno.test("toonParamsFromStyle: Diorama is soft shading (toonMix 0) with no bands", () => {
  const params = toonParamsFromStyle(dioramaStyleFixture());
  assertEquals(params.toonMix, 0);
  assertEquals(params.wrap, 0.3);
  assertEquals(params.bandCount, 0);
  assertEquals(params.bandThresholds, [1, 1, 1, 1]);
  assertEquals(params.bandValues, [1, 1, 1, 1, 1]);
  assertEquals(params.bandSoftness, 0);
});

Deno.test("toonParamsFromStyle: copies specular, shadow, rim and gradient values", () => {
  const params = toonParamsFromStyle(dioramaStyleFixture());
  assertEquals(params.specular, { threshold: 0.92, softness: 0.04, intensity: 0.25 });
  assertEquals(params.shadowTint, "#5A5B9E");
  assertEquals(params.shadowStrength, 0.45);
  assertEquals(params.minBrightness, 0.58);
  assertEquals(params.rim, { power: 3, intensity: 0.35, color: "#EAF4FF" });
  assertEquals(params.gradient, { top: 0.06, bottom: -0.1 });
});

Deno.test("toonParamsFromStyle: toon mode sets toonMix 1 and pads 3 bands to the fixed layout", () => {
  const style = dioramaStyleFixture();
  style.shading.mode = "toon";
  style.shading.bands = { thresholds: [0.35, 0.7], values: [0.55, 0.8, 1], softness: 0.03 };
  const params = toonParamsFromStyle(style);
  assertEquals(params.toonMix, 1);
  assertEquals(params.bandCount, 3);
  assertEquals(params.bandThresholds, [0.35, 0.7, 1, 1]);
  assertEquals(params.bandValues, [0.55, 0.8, 1, 1, 1]);
  assertEquals(params.bandSoftness, 0.03);
});

Deno.test("toonParamsFromStyle: two bands use one threshold", () => {
  const style = dioramaStyleFixture();
  style.shading.mode = "toon";
  style.shading.bands = { thresholds: [0.5], values: [0.6, 1], softness: 0.02 };
  const params = toonParamsFromStyle(style);
  assertEquals(params.bandCount, 2);
  assertEquals(params.bandThresholds, [0.5, 1, 1, 1]);
  assertEquals(params.bandValues, [0.6, 1, 1, 1, 1]);
});

Deno.test("toonParamsFromStyle: five bands fill the layout exactly; more are cut to five", () => {
  const style = dioramaStyleFixture();
  style.shading.mode = "toon";
  style.shading.bands = {
    thresholds: [0.2, 0.4, 0.6, 0.8],
    values: [0.5, 0.6, 0.7, 0.8, 0.9],
    softness: 0.01,
  };
  const five = toonParamsFromStyle(style);
  assertEquals(five.bandCount, 5);
  assertEquals(five.bandThresholds, [0.2, 0.4, 0.6, 0.8]);
  assertEquals(five.bandValues, [0.5, 0.6, 0.7, 0.8, 0.9]);

  style.shading.bands = {
    thresholds: [0.1, 0.2, 0.3, 0.4, 0.5],
    values: [0.4, 0.5, 0.6, 0.7, 0.8, 0.9],
    softness: 0.01,
  };
  const six = toonParamsFromStyle(style);
  assertEquals(six.bandCount, 5);
  assertEquals(six.bandThresholds, [0.1, 0.2, 0.3, 0.4]);
  assertEquals(six.bandValues, [0.4, 0.5, 0.6, 0.7, 0.8]);
});

Deno.test("toonParamsFromStyle: no specular section means no highlight", () => {
  const style = dioramaStyleFixture();
  delete style.shading.specular;
  assertEquals(toonParamsFromStyle(style).specular.intensity, 0);
});

Deno.test("toonSurfaceFromStyle: resolves a palette slot and takes the family's values", () => {
  const surface = toonSurfaceFromStyle(dioramaStyleFixture(), "vinyl", "coral");
  assertEquals(surface, { color: "#FF7B6B", roughness: 0.4, metalness: 0, wrap: 0.25 });
});

Deno.test("toonSurfaceFromStyle: a hex color passes through; a family without wrap gives -1", () => {
  const surface = toonSurfaceFromStyle(dioramaStyleFixture(), "emissive", "#123456");
  assertEquals(surface, { color: "#123456", roughness: 0.5, metalness: 0, wrap: -1 });
});

Deno.test("toonSurfaceFromStyle: an unknown palette slot throws TAE4002", () => {
  const error = assertThrows(() => toonSurfaceFromStyle(dioramaStyleFixture(), "vinyl", "corall"));
  assertEquals(isToyArtError(error, "TAE4002"), true);
});
