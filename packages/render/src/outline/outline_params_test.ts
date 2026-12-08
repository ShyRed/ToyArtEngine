/**
 * Outline hull math (REN-09, M03 contract §7.1).
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import {
  clampOutlineAccessibility,
  edgeInkWeight,
  hullRolesFor,
  isGameplayOutlineRole,
  OUTLINE_MIN_LIGHTNESS,
  outlineColorOklab,
  outlineOpacity,
  outlineWidthPx,
  shortestAngleDeg,
} from "./outline_params.ts";

const PARAMS = { darken: 0.45, chroma: 1.1, hueDeg: 280, huePull: 0.5 };

function hueOf(out: readonly number[]): number {
  const deg = (Math.atan2(out[2], out[1]) * 180) / Math.PI;
  return (deg + 360) % 360;
}

function oklab(lightness: number, chroma: number, hueDeg: number): [number, number, number] {
  const hue = (hueDeg * Math.PI) / 180;
  return [lightness, chroma * Math.cos(hue), chroma * Math.sin(hue)];
}

Deno.test("width scales from the 1080 p reference with a 1 px floor", () => {
  assertAlmostEquals(outlineWidthPx(1.25, 1080), 1.25, 1e-12);
  assertAlmostEquals(outlineWidthPx(1.25, 2160), 2.5, 1e-12);
  assertAlmostEquals(outlineWidthPx(1.5, 720), 1, 1e-12);
  assertEquals(outlineWidthPx(1.25, 720), 1, "0.83 px floors to 1");
  assertEquals(outlineWidthPx(1.25, 360), 1, "0.42 px floors to 1");
});

Deno.test("color: L × darken, C × chroma, hue pulled halfway toward hueDeg", () => {
  const out = [0, 0, 0];
  outlineColorOklab(oklab(0.8, 0.1, 200), PARAMS, out);
  assertAlmostEquals(out[0], 0.36, 1e-9);
  assertAlmostEquals(Math.hypot(out[1], out[2]), 0.11, 1e-9);
  assertAlmostEquals(hueOf(out), 240, 1e-6);
});

Deno.test("the hue moves along the shortest path, across 0°/360°", () => {
  const out = [0, 0, 0];
  outlineColorOklab(oklab(0.7, 0.1, 20), PARAMS, out); // 20° → 280° is -100° the short way
  assertAlmostEquals(hueOf(out), 330, 1e-6);
  assertEquals(shortestAngleDeg(350, 10), 20);
  assertEquals(shortestAngleDeg(10, 350), -20);
});

Deno.test("a near-gray base gets chroma 0.02 × chroma at the outline hue", () => {
  const out = [0, 0, 0];
  outlineColorOklab([0.9, 0.001, 0.002], PARAMS, out);
  assertAlmostEquals(Math.hypot(out[1], out[2]), 0.022, 1e-9);
  assertAlmostEquals(hueOf(out), 280, 1e-6);
});

Deno.test("outlines are never black: L stays at or above 0.22", () => {
  const out = [0, 0, 0];
  outlineColorOklab(oklab(0.3, 0.05, 100), PARAMS, out);
  assertEquals(out[0], OUTLINE_MIN_LIGHTNESS);
});

Deno.test("opacity per role: player uses playerOpacity; weights multiply unless always", () => {
  const params = { enabled: 1, targetWeight: 1, opacity: 0.6, playerOpacity: 0.8 };
  assertEquals(outlineOpacity("player", params, false), 0.8);
  assertEquals(outlineOpacity("hazard", params, false), 0.6);
  assertEquals(outlineOpacity("character", { ...params, targetWeight: 0 }, false), 0);
  assertAlmostEquals(outlineOpacity("character", { ...params, targetWeight: 0.5 }, false), 0.3);
  assertEquals(outlineOpacity("character", { ...params, enabled: 0, targetWeight: 0 }, true), 0.6);
});

Deno.test("hull roles: every gameplay role on medium/high, player/collectible/hazard on low", () => {
  assertEquals([...hullRolesFor("all")].sort(), [
    "character",
    "collectible",
    "hazard",
    "interactive",
    "player",
  ]);
  assertEquals([...hullRolesFor("limited")].sort(), ["collectible", "hazard", "player"]);
});

Deno.test("edge ink weight: 0.3 × enabled × environment target (0 in both shipped presets)", () => {
  assertAlmostEquals(edgeInkWeight(1, 1), 0.3, 1e-12);
  assertEquals(edgeInkWeight(1, 0), 0);
  assertAlmostEquals(edgeInkWeight(0.5, 1), 0.15, 1e-12);
});

Deno.test("M18 §13.5: gameplay outline roles and the clamped accessibility knobs", () => {
  for (const role of ["character", "player", "interactive", "collectible", "hazard"] as const) {
    assertEquals(isGameplayOutlineRole(role), true, role);
  }
  assertEquals(isGameplayOutlineRole("environment"), false);
  const out = new Float64Array(2);
  const clamp = (outlineScale: number, outlineOpacityFloor: number) => {
    clampOutlineAccessibility({ outlineScale, outlineOpacityFloor }, out);
    return [...out];
  };
  assertEquals(clamp(1, 0), [1, 0], "defaults");
  assertEquals(clamp(2, 1), [2, 1], "high contrast");
  assertEquals(clamp(5, 2), [3, 1]);
  assertEquals(clamp(0.5, -1), [1, 0]);
  assertEquals(clamp(Number.NaN, Number.NaN), [1, 0]);
});
