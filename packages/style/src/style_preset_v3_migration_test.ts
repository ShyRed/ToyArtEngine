import { assertEquals } from "@std/assert";
import { defineDocumentFormat, type DocumentFormat, loadDocument } from "@toyart/assets";
import { type StylePresetDocument, stylePresetDocumentFormat } from "./style_preset_document.ts";
import { UI_SOUND_ROLE_DEFAULTS, upgradeStylePresetV2 } from "./style_preset_migrations.ts";

const format: DocumentFormat<StylePresetDocument> = defineDocumentFormat<StylePresetDocument>(
  stylePresetDocumentFormat,
);

const V2_FIXTURE = new URL("../testdata/stylepreset_v2.stylepreset.json", import.meta.url);

const NO_BAKE = { recipe: "none", strength: 0, normalStrength: 0, tileM: 1 };

Deno.test("a v2 stylePreset document migrates through v3 with every new look switched off", async () => {
  const raw = JSON.parse(await Deno.readTextFile(V2_FIXTURE));
  assertEquals([raw.formatVersion, raw.preset.version], [2, 2]);
  const loaded = loadDocument(format, raw, { registry: null });
  const preset = loaded.preset;
  assertEquals([loaded.formatVersion, preset.version], [4, 4], "through v3 to the current version");
  // The expected v3 additions (M21 contract §4.3).
  assertEquals(preset.mood, "default");
  assertEquals(preset.moods, { default: {} });
  assertEquals(preset.shafts, {
    strength: 0,
    color: "#FFF2D0",
    decay: 0.95,
    length: 0.5,
    motes: 0,
  });
  assertEquals(preset.lighting.environment, { intensity: 0, reflection: 0 });
  assertEquals(preset.fog.skyAmount, 0);
  for (const family of Object.values(preset.materials)) assertEquals(family.bake, NO_BAKE);
  // Every v2 value is kept.
  assertEquals({ ...preset.lighting, environment: undefined }, {
    ...raw.preset.lighting,
    environment: undefined,
  });
  assertEquals({ ...preset.fog, skyAmount: undefined }, {
    ...raw.preset.fog,
    skyAmount: undefined,
  });
  assertEquals(preset.audio, {
    ...raw.preset.audio,
    sfx: {
      ...raw.preset.audio.sfx,
      roles: { ...UI_SOUND_ROLE_DEFAULTS, ...raw.preset.audio.sfx.roles },
    },
  });
  assertEquals(preset.palette, raw.preset.palette);
  assertEquals(preset.post, raw.preset.post);
});

Deno.test("the v2 -> v3 step is pure and keeps fields that are already there", () => {
  const preset = {
    version: 2,
    mood: "dusk",
    moods: { dusk: {} },
    fog: { skyAmount: 0.4 },
    materials: { clay: { bake: { recipe: "lumps" } }, wood: {} },
  };
  const before = structuredClone(preset);
  const migrated = upgradeStylePresetV2(preset) as Record<string, Record<string, unknown>>;
  assertEquals(preset, before, "input unchanged");
  assertEquals(migrated.version, 3 as unknown);
  assertEquals(migrated.mood, "dusk" as unknown);
  assertEquals(migrated.moods, { dusk: {} });
  assertEquals(migrated.fog.skyAmount, 0.4);
  assertEquals(migrated.materials.clay, { bake: { recipe: "lumps" } });
  assertEquals(migrated.materials.wood, { bake: NO_BAKE });
  assertEquals(upgradeStylePresetV2("nope"), "nope");
});
