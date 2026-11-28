import { assert, assertEquals } from "@std/assert";
import { MATERIAL_FAMILIES } from "../families.ts";
import { validateStylePreset } from "../validate_style_preset.ts";
import { dioramaPreset } from "./diorama.ts";
import { SHARED_PALETTE_SLOTS } from "./shared_slots.ts";
import { storybookPreset } from "./storybook.ts";

Deno.test("storybookPreset validates and is deeply frozen", () => {
  assertEquals(validateStylePreset(storybookPreset), storybookPreset);
  assert(Object.isFrozen(storybookPreset.palette.slots));
  assert(Object.isFrozen(storybookPreset.post.dof));
});

Deno.test("storybookPreset carries the §3.5 values", () => {
  const p = storybookPreset;
  assertEquals(p.id, "storybook");
  assertEquals(p.shading.mode, "toon");
  assertEquals(p.shading.bands, {
    thresholds: [0.3, 0.68],
    values: [0.62, 0.86, 1.0],
    softness: 0.04,
  });
  assertEquals(p.lighting.back, {
    color: "#FFFFFF",
    intensity: 0.6,
    elevationDeg: 30,
    azimuthDeg: 180,
  });
  assertEquals(p.outline.targets, ["collectibles", "hazards"]);
  assertEquals(p.post.grade.lift, "horizon");
  assertEquals(p.post.dof, {
    mode: "stage",
    startDepth: 10,
    fullDepth: 50,
    maxBlurPx: 2,
    foregroundBlurPx: 3,
    foregroundStart: 3,
  });
  assertEquals(p.sky.screenSpace, true);
  assertEquals(p.parallax.l3, { tint: 0.22, lightness: 0, contrast: 0.72 });
  assertEquals(p.living.beatBop.enabled, true);
});

Deno.test("storybook materials are Diorama's except the collectible's emissive", () => {
  assertEquals(Object.keys(storybookPreset.materials), [...MATERIAL_FAMILIES]);
  for (const family of MATERIAL_FAMILIES) {
    if (family === "collectible") continue;
    assertEquals(storybookPreset.materials[family], dioramaPreset.materials[family], family);
  }
  assertEquals(storybookPreset.materials.collectible.emissive, {
    intensity: 0.4,
    pulsePeriodS: 0,
    pulseAmount: 0,
  });
});

Deno.test("both shipped presets define every shared palette slot", () => {
  for (const preset of [dioramaPreset, storybookPreset]) {
    for (const slot of SHARED_PALETTE_SLOTS) {
      assert(Object.hasOwn(preset.palette.slots, slot), `${preset.id} lacks ${slot}`);
    }
  }
});
