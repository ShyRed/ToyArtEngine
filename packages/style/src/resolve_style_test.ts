import { assert, assertEquals, assertNotStrictEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "@toyart/core";
import { dioramaPreset } from "./presets/diorama.ts";
import { getStylePreset, resolveStyle } from "./resolve_style.ts";
import type { StyleOverride, StylePreset, StylePresetId } from "./style_preset.ts";

function throwsCode(fn: () => unknown, code: `TAE${number}`): ToyArtError {
  const error = assertThrows(fn);
  assert(isToyArtError(error, code), String(error));
  return error;
}

Deno.test("getStylePreset returns the shipped Diorama preset", () => {
  assertEquals(getStylePreset("diorama") === dioramaPreset, true);
});

Deno.test("getStylePreset with an unknown id throws TAE4003 with did-you-mean", () => {
  const error = throwsCode(() => getStylePreset("dioram" as StylePresetId), "TAE4003");
  assertEquals(
    error.message.split("\n").slice(0, 2).join("\n"),
    'TAE4003 Unknown Style Preset: Style Preset "dioram".\n' +
      'Why: No shipped or registered Style Preset has this id (shipped: "diorama", "storybook"). Did you mean "diorama"?',
  );
  throwsCode(() => getStylePreset("storybok" as StylePresetId), "TAE4003");
  throwsCode(() => getStylePreset("toString" as StylePresetId), "TAE4003");
});

Deno.test("resolveStyle with an id returns a fresh, mutable copy of the preset", () => {
  const resolved = resolveStyle("diorama");
  assertEquals(resolved, dioramaPreset);
  assertNotStrictEquals(resolved, dioramaPreset);
  assertNotStrictEquals(resolved.camera, dioramaPreset.camera);
  resolved.camera.fovDeg = 30; // not frozen
  assertEquals(dioramaPreset.camera.fovDeg, 22);
});

Deno.test("resolveStyle accepts a full StylePreset object as base", () => {
  const custom = { ...structuredClone(dioramaPreset), id: "myGame" } as StylePreset;
  assertEquals(resolveStyle(custom).id, "myGame");
});

Deno.test("overrides deep-merge: siblings of overridden fields keep their base values", () => {
  const resolved = resolveStyle("diorama", [{ camera: { fovDeg: 30, follow: { damping: 25 } } }]);
  assertEquals(resolved.camera.fovDeg, 30);
  assertEquals(resolved.camera.follow, { stiffness: 120, damping: 25, mass: 1 });
  assertEquals(resolved.camera.distance, 28);
  assertEquals(resolved.lighting, dioramaPreset.lighting);
});

Deno.test("overrides apply in order; later ones win", () => {
  const resolved = resolveStyle("diorama", [
    { post: { grain: 0 }, rim: { intensity: 0.5 } },
    { rim: { intensity: 0.6 } },
  ]);
  assertEquals(resolved.post.grain, 0);
  assertEquals(resolved.rim.intensity, 0.6);
});

Deno.test("arrays are replaced, never merged item by item", () => {
  const resolved = resolveStyle("diorama", [
    { outline: { targets: ["characters"] }, animation: { squashClamp: [0.7, 1.3] } },
  ]);
  assertEquals(resolved.outline.targets, ["characters"]);
  assertEquals(resolved.animation.squashClamp, [0.7, 1.3]);
});

Deno.test("palette slots merge per slot; slots missing in the override keep the base value", () => {
  const resolved = resolveStyle("diorama", [
    { palette: { slots: { "felt-grass": "#70B050", "neon-pink": "#FF00AA" }, ink: "#202030" } },
  ]);
  assertEquals(resolved.palette.slots["felt-grass"], "#70B050");
  assertEquals(resolved.palette.slots["neon-pink"], "#FF00AA");
  assertEquals(resolved.palette.slots["coral"], "#FF7B6B");
  assertEquals(resolved.palette.ink, "#202030");
  assertEquals(resolved.palette.sky, "#CFE4FF");
});

Deno.test("an optional section can be added (toon bands, back light)", () => {
  const resolved = resolveStyle("diorama", [{
    shading: { mode: "toon", bands: { thresholds: [0.5], values: [0.6, 1], softness: 0.03 } },
    lighting: { back: { color: "#FFFFFF", intensity: 0.4, elevationDeg: 30, azimuthDeg: 180 } },
  }]);
  assertEquals(resolved.shading.mode, "toon");
  assertEquals(resolved.shading.bands, { thresholds: [0.5], values: [0.6, 1], softness: 0.03 });
  assertEquals(resolved.shading.wrap, 0.3);
  assertEquals(resolved.lighting.back?.azimuthDeg, 180);
});

Deno.test("a tagged union override in the same case merges; another case replaces it", () => {
  const tiltShift = dioramaPreset.post.dof;
  assert(tiltShift.mode === "tiltShift");
  const same = resolveStyle("diorama", [{ post: { dof: { mode: "tiltShift", band: 0.2 } } }]);
  assertEquals(same.post.dof, { ...tiltShift, band: 0.2 });

  const withoutTag = resolveStyle("diorama", [{ post: { dof: { maxBlurPx: 9 } } }]);
  assertEquals(withoutTag.post.dof, { ...tiltShift, maxBlurPx: 9 });

  const off = resolveStyle("diorama", [{ post: { dof: { mode: "off" } } }]);
  assertEquals(off.post.dof, { mode: "off" });
});

Deno.test("resolveStyle mutates neither the base nor the overrides", () => {
  const base = structuredClone(dioramaPreset) as StylePreset;
  const override: StyleOverride = { palette: { slots: { "felt-grass": "#70B050" } } };
  const baseCopy = structuredClone(base);
  const overrideCopy = structuredClone(override);
  const resolved = resolveStyle(base, [override]);
  assertEquals(base, baseCopy);
  assertEquals(override, overrideCopy);
  resolved.palette.slots["coral"] = "#000000";
  assertEquals(base.palette.slots["coral"], "#FF7B6B");
});

Deno.test("an override that makes the preset invalid throws TAE4001 listing every problem", () => {
  const error = throwsCode(
    () =>
      resolveStyle(
        "diorama",
        [{
          camera: { fovDeg: 0 },
          shading: { mode: "toon" },
          rim: { colr: 1 },
        }] as unknown as StyleOverride[],
      ),
    "TAE4001",
  );
  const paths = error.problems.map((problem) => problem.path);
  assert(paths.some((p) => p.endsWith("camera.fovDeg")), String(paths));
  assert(paths.includes("shading.bands"), String(paths));
  assert(error.problems.some((p) => p.message.includes('"colr"')), String(paths));
});

Deno.test("a string palette id expands to the named palette (STY-09); unknown ids throw TAE4006", () => {
  const twilight = resolveStyle("storybook", [{ palette: "storybook/twilight" }]);
  assertEquals(twilight.palette.slots["sky-top"], "#3B2E7E");
  assertEquals(twilight.palette.horizon, "#FFC2CC");
  // Slots the named palette lacks keep the base value (per-slot merge).
  const onDiorama = resolveStyle("diorama", [{ palette: "storybook/twilight" }]);
  assertEquals(onDiorama.palette.slots.canopy, dioramaPreset.palette.slots.canopy);
  assertEquals(onDiorama.palette.slots["hero-primary"], "#FF6B6B");
  const error = throwsCode(
    () => resolveStyle("diorama", [{ palette: "storybook/twiligth" }]),
    "TAE4006",
  );
  assert(error.message.includes("storybook/twilight"), "did-you-mean");
});

Deno.test("a non-object override throws TAE4001 naming its index", () => {
  const error = throwsCode(
    () => resolveStyle("diorama", [{}, null as unknown as StyleOverride]),
    "TAE4001",
  );
  assertEquals(error.problems.map((problem) => problem.path), ["overrides[1]"]);
});

Deno.test("an unknown base id throws TAE4003", () => {
  throwsCode(() => resolveStyle("nope" as StylePresetId), "TAE4003");
});

Deno.test("an invalid base preset throws TAE4001", () => {
  const broken = { ...structuredClone(dioramaPreset), version: 3 } as unknown as StylePreset;
  throwsCode(() => resolveStyle(broken), "TAE4001");
});
