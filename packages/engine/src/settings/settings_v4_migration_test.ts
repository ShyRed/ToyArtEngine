/**
 * Settings v4 (M18 contract §3): the defaults of the new fields, the v3 fixture migrating to the v4
 * fixture with every v3 value kept, the pure `settingsV3ToV4` step, and the grid checks of the text
 * scale, game speed and Touch Layout customisation.
 *
 * Needs --allow-read (the fixtures).
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { loadDocument } from "@toyart/assets";
import { isToyArtError } from "@toyart/core";
import { DEFAULT_SETTINGS, settingsFormat } from "./settings_format.ts";
import { settingsV3ToV4 } from "./settings_migrations.ts";

const load = (raw: unknown) => loadDocument(settingsFormat, raw, { registry: null });

async function fixture(name: string): Promise<Record<string, unknown>> {
  return JSON.parse(await Deno.readTextFile(new URL(`./testdata/${name}`, import.meta.url)));
}

Deno.test("v4 defaults: touch layout, accessibility assists off, dynamic resolution on, cap auto", () => {
  assertEquals(DEFAULT_SETTINGS.input.touchLayout, {
    mirrored: false,
    scale: 1,
    opacity: 0.7,
    controls: {},
  });
  const { textScale, colorVision, highContrast, reduceFlashing } = DEFAULT_SETTINGS.accessibility;
  assertEquals([textScale, colorVision, highContrast, reduceFlashing], [1, "off", false, false]);
  const { holdToToggle, gameSpeed, jumpAssist, aimAssist } = DEFAULT_SETTINGS.accessibility;
  assertEquals([holdToToggle, gameSpeed, jumpAssist, aimAssist], [false, 1, false, false]);
  assertEquals(DEFAULT_SETTINGS.graphics, {
    resolutionScale: 1,
    dynamicResolution: true,
    frameRateCap: "auto",
  });
});

Deno.test("the v3 fixture migrates to the v4 fixture, every v3 value kept", async () => {
  const v3 = await fixture("settings.v3.settings.json");
  const v4 = await fixture("settings.v4.settings.json");
  assertEquals(v3.formatVersion, 3);
  assertEquals(v4.formatVersion, 4);
  const { type: _type, formatVersion: _version, ...v3Body } = v3;
  const { type: _t, formatVersion: _v, ...v4Body } = v4;
  assertEquals(settingsV3ToV4(v3Body), v4Body, "the v3 -> v4 step yields the v4 fixture");
  const loaded = load(v3);
  assertEquals(loaded as unknown, load(v4) as unknown, "both reach the current version alike");
  assertEquals(loaded.graphics.resolutionScale, 0.75);
  assertEquals(loaded.accessibility.reduceMotion, "on");
  assertEquals(loaded.input.hapticsIntensity, 0.8);
});

Deno.test("settingsV3ToV4 writes literal defaults, keeps present values, leaves non-objects", () => {
  assertEquals(settingsV3ToV4({ theme: "style" }), {
    theme: "style",
    input: { touchLayout: { mirrored: false, scale: 1, opacity: 0.7, controls: {} } },
    accessibility: {
      textScale: 1,
      colorVision: "off",
      highContrast: false,
      reduceFlashing: false,
      holdToToggle: false,
      gameSpeed: 1,
      jumpAssist: false,
      aimAssist: false,
    },
    graphics: { dynamicResolution: true, frameRateCap: "auto" },
  });
  const kept = settingsV3ToV4({
    accessibility: { textScale: 1.5, cameraShake: 0 },
    graphics: { resolutionScale: 0.5, frameRateCap: "30" },
    input: { preset: "x", touchLayout: { mirrored: true } },
  });
  assertEquals((kept.accessibility as Record<string, unknown>).textScale, 1.5);
  assertEquals((kept.accessibility as Record<string, unknown>).cameraShake, 0);
  assertEquals(kept.graphics, {
    dynamicResolution: true,
    frameRateCap: "30",
    resolutionScale: 0.5,
  });
  assertEquals((kept.input as Record<string, unknown>).touchLayout, {
    mirrored: true,
    scale: 1,
    opacity: 0.7,
    controls: {},
  });
  const broken = settingsV3ToV4({ graphics: 3, accessibility: "x", input: [] });
  assertEquals([broken.graphics, broken.accessibility, broken.input], [3, "x", []]);
});

Deno.test("the migration never shares the defaults' objects between documents", () => {
  const a = settingsV3ToV4({}) as { input: { touchLayout: { controls: object } } };
  const b = settingsV3ToV4({}) as { input: { touchLayout: { controls: object } } };
  assertEquals(a.input.touchLayout.controls === b.input.touchLayout.controls, false);
});

Deno.test("off-grid and out-of-range v4 values are problems", () => {
  const touch = DEFAULT_SETTINGS.input.touchLayout;
  const override = { x: 0.5, y: 0.5, scale: 1, opacity: 1 };
  const bad = [
    { accessibility: { ...DEFAULT_SETTINGS.accessibility, textScale: 1.1 } },
    { accessibility: { ...DEFAULT_SETTINGS.accessibility, textScale: 2.25 } },
    { accessibility: { ...DEFAULT_SETTINGS.accessibility, gameSpeed: 0.55 } },
    { accessibility: { ...DEFAULT_SETTINGS.accessibility, gameSpeed: 0.4 } },
    { accessibility: { ...DEFAULT_SETTINGS.accessibility, colorVision: "grey" } },
    { graphics: { ...DEFAULT_SETTINGS.graphics, frameRateCap: "120" } },
    { input: { ...DEFAULT_SETTINGS.input, touchLayout: { ...touch, scale: 1.52 } } },
    { input: { ...DEFAULT_SETTINGS.input, touchLayout: { ...touch, opacity: 0.1 } } },
    {
      input: {
        ...DEFAULT_SETTINGS.input,
        touchLayout: { ...touch, controls: { "platformer/buttonA": override } },
      },
    },
    {
      input: {
        ...DEFAULT_SETTINGS.input,
        touchLayout: { ...touch, controls: { "topDown/buttonA": { ...override, scale: 0.82 } } },
      },
    },
  ];
  for (const patch of bad) {
    const error = assertThrows(() => load({ ...DEFAULT_SETTINGS, ...patch }));
    assertEquals(isToyArtError(error) && error.code, "TAE7201", JSON.stringify(patch));
  }
});

Deno.test("every value on the v4 grids loads", () => {
  for (const textScale of [1, 1.25, 1.5, 1.75, 2]) {
    const accessibility = { ...DEFAULT_SETTINGS.accessibility, textScale };
    assertEquals(load({ ...DEFAULT_SETTINGS, accessibility }).accessibility.textScale, textScale);
  }
  for (let tenths = 5; tenths <= 10; tenths++) {
    const accessibility = { ...DEFAULT_SETTINGS.accessibility, gameSpeed: tenths / 10 };
    assertEquals(load({ ...DEFAULT_SETTINGS, accessibility }).accessibility.gameSpeed, tenths / 10);
  }
  const touchLayout = {
    mirrored: true,
    scale: 1.35,
    opacity: 0.2,
    controls: { "sideScroller/buttonA": { x: 0.1, y: 0.9, scale: 0.75, opacity: 0.55 } },
  };
  const input = { ...DEFAULT_SETTINGS.input, touchLayout };
  assertEquals(load({ ...DEFAULT_SETTINGS, input }).input.touchLayout, touchLayout);
});
