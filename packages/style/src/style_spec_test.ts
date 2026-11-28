import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { dioramaPreset } from "./presets/diorama.ts";
import { storybookPreset } from "./presets/storybook.ts";
import { normalizeBlend } from "./style_blend.ts";
import type { StylePreset } from "./style_preset.ts";
import { createStyleRegistry } from "./style_registry.ts";
import { completeStylePreset, resolveStyleSpec } from "./style_spec.ts";
import { encodeStyle } from "./vector/encode_style.ts";
import { STYLE_LAYOUT } from "./vector/style_layout.ts";
import { createStyleState } from "./style_state.ts";
import { validateStylePreset } from "./validate_style_preset.ts";
import { FLOAT_BRANCH, FLOAT_KIND, KIND_ANGLE } from "./vector/channel_tables.ts";

function code(fn: () => unknown, expected: `TAE${number}`) {
  const error = assertThrows(fn);
  assert(isToyArtError(error, expected), String(error));
  return error;
}

Deno.test("blend weights are normalized to sum 1, key order kept", () => {
  assertEquals(normalizeBlend({ diorama: 3, storybook: 1 }), { diorama: 0.75, storybook: 0.25 });
  assertEquals(Object.keys(normalizeBlend({ storybook: 1, diorama: 1 })), ["storybook", "diorama"]);
  const state = createStyleState(
    { blend: { diorama: 7, storybook: 3 } },
    [],
    createStyleRegistry(),
  );
  assertEquals(state.base, { blend: { diorama: 0.7, storybook: 0.3 }, overrides: 0 });
});

Deno.test("TAE4005: empty blend, negative, non-finite or all-zero weights", () => {
  code(() => resolveStyleSpec({ blend: {} }), "TAE4005");
  code(() => resolveStyleSpec({ blend: { diorama: -1, storybook: 2 } }), "TAE4005");
  code(() => resolveStyleSpec({ blend: { diorama: Infinity } }), "TAE4005");
  code(() => resolveStyleSpec({ blend: { diorama: NaN } }), "TAE4005");
  code(() => resolveStyleSpec({ blend: { diorama: 0, storybook: 0 } }), "TAE4005");
});

Deno.test("TAE4003 with did-you-mean for an unknown preset id", () => {
  const error = code(() => resolveStyleSpec({ blend: { dioramma: 1 } }), "TAE4003");
  assert(error.message.includes('"diorama"'), error.message);
});

Deno.test("exit criterion 3 shape: { blend: 0.7/0.3, overrides } is the channel-wise mix plus overrides", () => {
  const preset = resolveStyleSpec({
    blend: { diorama: 0.7, storybook: 0.3 },
    overrides: { post: { grain: 0 }, palette: { slots: { "hero-primary": "#3E6FD0" } } },
  });
  assertEquals(preset.post.grain, 0);
  assertEquals(preset.palette.slots["hero-primary"], "#3E6FD0");
  assertAlmostEquals(preset.lighting.key.intensity, 0.7 * 2.2 + 0.3 * 2.6, 1e-12);
  const state = createStyleState(
    { blend: { diorama: 0.7, storybook: 0.3 }, overrides: { post: { grain: 0 } } },
    [],
    createStyleRegistry(),
  );
  const d = encodeStyle(dioramaPreset);
  const s = encodeStyle(storybookPreset);
  const grain = STYLE_LAYOUT.channels.find((c) => c.path === "post.grain")!.offset;
  for (let i = 0; i < STYLE_LAYOUT.size; i++) {
    if (i === grain) {
      assertEquals(state.vector[i], 0);
      continue;
    }
    // Angles take the circular mean and branch-local channels renormalize (both tested in
    // blend_vectors_test.ts); every other float is the plain weighted mix.
    if (FLOAT_KIND[i] === KIND_ANGLE || FLOAT_BRANCH[i] !== 0) continue;
    assertAlmostEquals(state.vector[i], 0.7 * d[i] + 0.3 * s[i], 1e-9, `float ${i}`);
  }
});

Deno.test("TAE4012: blend contributors or an override with another projection", () => {
  const registry = createStyleRegistry();
  const ortho = { ...structuredClone(dioramaPreset), id: "ortho" } as StylePreset;
  ortho.camera.projection = "nearOrtho";
  registry.registerPreset(ortho);
  code(() => resolveStyleSpec({ blend: { diorama: 0.5, ortho: 0.5 } }, registry), "TAE4012");
  code(
    () =>
      resolveStyleSpec({
        blend: { diorama: 1 },
        overrides: { camera: { projection: "nearOrtho" } },
      }),
    "TAE4012",
  );
  // A zero-weight contributor does not contribute, and a single preset may use any projection.
  assertEquals(resolveStyleSpec({ blend: { diorama: 1, ortho: 0 } }, registry).id, "diorama");
  assertEquals(resolveStyleSpec("ortho" as never, registry).camera.projection, "nearOrtho");
});

Deno.test("a string palette override uses the registry (registered palettes too)", () => {
  const registry = createStyleRegistry();
  registry.registerPalette("myGame/night", {
    ...structuredClone(storybookPreset.palette),
    horizon: "#202040",
  });
  const preset = resolveStyleSpec({
    blend: { storybook: 1 },
    overrides: { palette: "myGame/night" },
  }, registry);
  assertEquals(preset.palette.horizon, "#202040");
  code(
    () =>
      resolveStyleSpec(
        { blend: { storybook: 1 }, overrides: { palette: "myGame/nite" } },
        registry,
      ),
    "TAE4006",
  );
});

Deno.test("completeStylePreset fills missing fields from Diorama and validates", () => {
  const night = completeStylePreset({
    id: "myGame/night",
    palette: { slots: { "hero-primary": "#4F7BE0" }, shadowTint: "#2C2A6E" },
    lighting: { key: { intensity: 1.4 } },
  });
  assertEquals([night.id, night.lighting.key.intensity], ["myGame/night", 1.4]);
  assertEquals(night.camera, dioramaPreset.camera);
  code(() => completeStylePreset({ id: "bad", camera: { near: 900 } }), "TAE4001");
});

Deno.test("decoded angles stay in their schema range, so a materialized style validates", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  state.push({ outline: { hueDeg: 20 } }, { weight: 0.9 }); // 280° → 20° by the short way
  state.evaluate({ fixedDelta: 1 / 60 }, [], []);
  assertAlmostEquals(
    state.preset.outline.hueDeg,
    10,
    1e-9,
    "370° in the vector, 10° in the preset",
  );
  validateStylePreset(structuredClone(state.preset) as StylePreset);
  const registry = createStyleRegistry();
  const at = (id: string, azimuthDeg: number): StylePreset => {
    const preset = structuredClone(dioramaPreset) as StylePreset;
    preset.id = id;
    preset.sky.sun.azimuthDeg = azimuthDeg;
    preset.lighting.key.azimuthDeg = Math.max(-180, Math.min(180, azimuthDeg));
    return preset;
  };
  registry.registerPreset(at("a", 170));
  registry.registerPreset(at("b", -160));
  const blended = resolveStyleSpec({ blend: { a: 0.5, b: 0.5 } }, registry);
  assertAlmostEquals(blended.lighting.key.azimuthDeg, -175, 1e-9);
  validateStylePreset(blended);
  createStyleState("diorama", [], registry).set(blended); // the snapshot can be set again
});

Deno.test("a Preset Blend equals a transition through the same weight (magnitudes in degrees)", () => {
  const registry = createStyleRegistry();
  const narrow = structuredClone(dioramaPreset) as StylePreset;
  narrow.id = "narrow";
  narrow.camera.fovDeg = 20;
  narrow.lighting.key.elevationDeg = 10;
  const wide = structuredClone(dioramaPreset) as StylePreset;
  wide.id = "wide";
  wide.camera.fovDeg = 90;
  wide.lighting.key.elevationDeg = 80;
  registry.registerPreset(narrow);
  registry.registerPreset(wide);
  const blend = resolveStyleSpec({ blend: { narrow: 0.25, wide: 0.75 } }, registry);
  const state = createStyleState({ blend: { narrow: 1 } }, [], registry);
  state.transition({ blend: { wide: 1 } }, { durationS: 1, ease: "linear" });
  for (let tick = 0; tick < 45; tick++) state.evaluate({ fixedDelta: 1 / 60 }, [], []);
  assertAlmostEquals(blend.camera.fovDeg, state.preset.camera.fovDeg, 1e-9);
  assertAlmostEquals(blend.lighting.key.elevationDeg, state.preset.lighting.key.elevationDeg, 1e-9);
  assertAlmostEquals(blend.camera.fovDeg, 72.5, 1e-9);
});
