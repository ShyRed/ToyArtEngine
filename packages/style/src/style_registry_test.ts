import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { dioramaPreset } from "./presets/diorama.ts";
import { SHIPPED_PALETTES } from "./presets/palettes.ts";
import type { StylePalette, StylePreset } from "./style_preset.ts";
import { createStyleRegistry } from "./style_registry.ts";

function code(fn: () => unknown, expected: `TAE${number}`) {
  const error = assertThrows(fn);
  assert(isToyArtError(error, expected), String(error));
  return error;
}

Deno.test("a new registry has the shipped presets, palettes and the reduceMotion layer", () => {
  const registry = createStyleRegistry();
  assertEquals(registry.preset("diorama").id, "diorama");
  assertEquals(registry.preset("storybook").id, "storybook");
  for (const id of Object.keys(SHIPPED_PALETTES)) assert(registry.palette(id));
  assertEquals(registry.layer("reduceMotion"), {
    animation: { motionScale: 0.5 },
    camera: { shakeScale: 0, rollDeg: 0 },
  });
});

Deno.test("unknown ids: TAE4003 presets, TAE4006 palettes, TAE4007 layers (did-you-mean)", () => {
  const registry = createStyleRegistry();
  assert(code(() => registry.preset("storybok"), "TAE4003").message.includes('"storybook"'));
  assert(code(() => registry.palette("storybook/candi"), "TAE4006").message.includes("candy"));
  assert(code(() => registry.layer("reduceMotio"), "TAE4007").message.includes("reduceMotion"));
});

Deno.test("register* with a taken id: identical value is a no-op, a different one TAE4013", () => {
  const registry = createStyleRegistry();
  const cave = { lighting: { key: { intensity: 1.2 } } };
  registry.registerLayer("cave", cave);
  registry.registerLayer("cave", structuredClone(cave));
  code(() => registry.registerLayer("cave", { lighting: { key: { intensity: 1.3 } } }), "TAE4013");
  const preset = { ...structuredClone(dioramaPreset), id: "myGame/day" } as StylePreset;
  registry.registerPreset(preset);
  registry.registerPreset(structuredClone(preset));
  code(
    () => registry.registerPreset({ ...preset, version: 2, post: { ...preset.post, grain: 0 } }),
    "TAE4013",
  );
  const palette = structuredClone(dioramaPreset.palette) as StylePalette;
  registry.registerPalette("myGame/day", palette);
  registry.registerPalette("myGame/day", structuredClone(palette));
  code(() => registry.registerPalette("myGame/day", { ...palette, ink: "#000011" }), "TAE4013");
});

Deno.test("shipped ids can never be replaced, not even by an identical value", () => {
  const registry = createStyleRegistry();
  code(() => registry.registerPreset(structuredClone(dioramaPreset) as StylePreset), "TAE4013");
  code(
    () =>
      registry.registerPalette(
        "storybook/twilight",
        structuredClone(SHIPPED_PALETTES["storybook/twilight"]) as StylePalette,
      ),
    "TAE4013",
  );
  code(
    () => registry.registerLayer("reduceMotion", structuredClone(registry.layer("reduceMotion"))),
    "TAE4013",
  );
});

Deno.test("registerPreset and registerPalette validate (TAE4001)", () => {
  const registry = createStyleRegistry();
  const broken = { ...structuredClone(dioramaPreset), id: "broken" } as StylePreset;
  broken.camera.near = 900;
  code(() => registry.registerPreset(broken), "TAE4001");
  const palette = structuredClone(dioramaPreset.palette) as StylePalette;
  delete palette.slots["hero-primary"];
  code(() => registry.registerPalette("noHero", palette), "TAE4001");
  // A palette without the "rim" slot is fine: Style Colors are checked against presets, not palettes.
  const minimal = structuredClone(dioramaPreset.palette) as StylePalette;
  delete minimal.slots.rim;
  registry.registerPalette("minimal", minimal);
  assertEquals(registry.palette("minimal").slots.rim, undefined);
});

Deno.test('a parsed *.style.json (with its "$schema" key) registers and sets as it is', async () => {
  const text = await Deno.readTextFile(
    new URL("../presets/storybook.style.json", import.meta.url),
  );
  const json = JSON.parse(text) as Record<string, unknown>;
  assertEquals(typeof json.$schema, "string");
  const registry = createStyleRegistry();
  registry.registerPreset({ ...json, id: "custom" } as unknown as StylePreset);
  const registered = registry.preset("custom") as unknown as Record<string, unknown>;
  assertEquals(registered.$schema, undefined, "the editor hint is not part of the preset");
  assertEquals(registry.preset("custom").shading.mode, "toon");
});

Deno.test("the deprecated register alias of registerLayer is gone (M04 §18.1)", () => {
  const registry = createStyleRegistry();
  assertEquals("register" in registry, false);
});

Deno.test("both shipped presets carry animation.steppingFps 0 (smooth, ANI-08)", () => {
  const registry = createStyleRegistry();
  assertEquals(registry.preset("diorama").animation.steppingFps, 0);
  assertEquals(registry.preset("storybook").animation.steppingFps, 0);
});

Deno.test('both preset files point "$schema" at the generated schemas/style-preset.schema.json', async () => {
  for (const name of ["diorama", "storybook"]) {
    const url = new URL(`../presets/${name}.style.json`, import.meta.url);
    const json = JSON.parse(await Deno.readTextFile(url));
    assertEquals(json.$schema, "../../../schemas/style-preset.schema.json", name);
  }
});
