/**
 * The M18 Renderer members before their streams fill them (contract §5.3, §8.1, §9.1, §10, §11,
 * §13.1, §13.7): the defaults, the inert behaviour, and the new Quality Preset values.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { FLASH_LIMIT_PER_SECOND } from "./flash.ts";
import { DYNAMIC_RESOLUTION_MIN, DYNAMIC_RESOLUTION_STEP } from "./dynamic_resolution.ts";
import { qualitySettings } from "./quality.ts";
import { RendererFacade } from "./renderer_facade.ts";

Deno.test("accessibility knobs, Animation LOD and device loss start at their defaults", () => {
  const renderer = new RendererFacade("high", 1);
  assertEquals(renderer.accessibility, {
    tiltShiftScale: 1,
    cameraLagScale: 1,
    outlineScale: 1,
    outlineOpacityFloor: 0,
    flashIntensityScale: 1,
    bloomScale: 1,
  });
  assertEquals(renderer.animationLod, { enabled: true, nearM: 20, midM: 50 });
  assertEquals([renderer.deviceLosses, renderer.recovering], [0, false]);
  assertEquals([renderer.stats.gpuMs, renderer.stats.scale], [null, 1]);
  assertEquals(renderer.models.skinnedSampled, 0);
});

Deno.test("dynamic resolution is on and sits at the Player's resolution scale", () => {
  const renderer = new RendererFacade("high", 1);
  assertEquals(renderer.dynamicResolution.enabled, true);
  assertEquals([renderer.dynamicResolution.scale, renderer.dynamicResolution.ceiling], [1, 1]);
  renderer.resolutionScale = 0.75;
  assertEquals([renderer.dynamicResolution.scale, renderer.dynamicResolution.ceiling], [
    0.75,
    0.75,
  ]);
  assertEquals(renderer.stats.scale, 0.75);
  renderer.dynamicResolution.enabled = false;
  assertEquals(renderer.dynamicResolution.enabled, false);
  assertEquals([DYNAMIC_RESOLUTION_MIN, DYNAMIC_RESOLUTION_STEP], [0.5, 0.1]);
});

Deno.test("flash() counts each request and reports no limiter activity yet", () => {
  const renderer = new RendererFacade("low", 1);
  assertEquals(renderer.flash(), true);
  assertEquals(renderer.flash({ intensity: 0.4, durationS: 0.1 }), true);
  assertEquals(renderer.flashStats, {
    requested: 2,
    suppressed: 0,
    guardOnsets: 0,
    guardDamped: 0,
    outputOnsetsMaxPerSecond: 0,
  });
  assertEquals(FLASH_LIMIT_PER_SECOND, 3);
});

Deno.test("Quality Presets carry the M18 asset, Animation LOD and Open World values", () => {
  const pick = (level: "low" | "medium" | "high") => {
    const { textureMipSkip, meshLodBias, animationLodScale, openWorldRings } = qualitySettings(
      level,
    );
    return { textureMipSkip, meshLodBias, animationLodScale, openWorldRings };
  };
  assertEquals(pick("low"), {
    textureMipSkip: 1,
    meshLodBias: 1,
    animationLodScale: 0.5,
    openWorldRings: { render: 2, lowDetail: 4 },
  });
  assertEquals(pick("medium"), {
    textureMipSkip: 0,
    meshLodBias: 0,
    animationLodScale: 0.75,
    openWorldRings: { render: 3, lowDetail: 6 },
  });
  assertEquals(pick("high"), {
    textureMipSkip: 0,
    meshLodBias: 0,
    animationLodScale: 1,
    openWorldRings: { render: 3, lowDetail: 6 },
  });
});
