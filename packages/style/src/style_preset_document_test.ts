import { assertEquals, assertThrows } from "@std/assert";
import { defineDocumentFormat, type DocumentFormat, loadDocument } from "@toyart/assets";
import { isToyArtError } from "@toyart/core";
import { dioramaPreset } from "./presets/diorama.ts";
import { type StylePresetDocument, stylePresetDocumentFormat } from "./style_preset_document.ts";

/** The structural format is a valid `DocumentFormat` (define-time checks included). */
const format: DocumentFormat<StylePresetDocument> = defineDocumentFormat<StylePresetDocument>(
  stylePresetDocumentFormat,
);

function documentOf(id: string, preset: unknown): Record<string, unknown> {
  return { type: "stylePreset", formatVersion: 3, id, preset };
}

const V1_FIXTURE = new URL("../testdata/stylepreset_v1.stylepreset.json", import.meta.url);

Deno.test("a v1 stylePreset document migrates through v2 and v3 to v4 with the Diorama Audio Feel values", async () => {
  const raw = JSON.parse(await Deno.readTextFile(V1_FIXTURE));
  assertEquals([raw.formatVersion, raw.preset.version], [1, 1]);
  const loaded = loadDocument(format, raw, { registry: null });
  assertEquals(loaded.formatVersion, 4);
  assertEquals(loaded.preset.version, 4);
  assertEquals(loaded.preset.mood, "default");
  const audio = loaded.preset.audio;
  // v1 values are kept.
  assertEquals([audio.musicStyle, audio.reverb.wet], ["night-garden", 0.2]);
  // The new fields carry the Diorama values of M14 §13.
  assertEquals([audio.listener, audio.stereoWidth, audio.sfx.pitchSemitones], ["target", 1, 0]);
  assertEquals(audio.sfx.roles, dioramaPreset.audio.sfx.roles);
});

Deno.test("the v1 -> v2 step is pure and keeps Audio Feel fields that are already there", () => {
  const preset = { version: 1, audio: { stereoWidth: 0.3, sfx: { roles: { jump: "sfx.pop" } } } };
  const body = { id: "data.style-x", preset };
  const before = structuredClone(body);
  const migrated = format.migrations[0].migrate(body) as {
    readonly preset: typeof dioramaPreset;
  };
  assertEquals(body, before, "input unchanged");
  assertEquals(migrated.preset.audio.stereoWidth, 0.3);
  assertEquals(migrated.preset.audio.sfx.roles.jump, "sfx.pop");
  assertEquals(migrated.preset.audio.sfx.roles.land, "sfx.feltThump");
  assertEquals(migrated.preset.audio.listener, "target");
});

Deno.test("a saved Style Preset loads as a stylePreset data document", () => {
  const preset = structuredClone({ ...dioramaPreset, id: "dusk" });
  const loaded = loadDocument(format, documentOf("data.style-dusk", preset), { registry: null });
  assertEquals(loaded.type, "stylePreset");
  assertEquals(loaded.id, "data.style-dusk");
  assertEquals(loaded.preset.id, "dusk");
  assertEquals(format.assetType, "data");
});

Deno.test("a stylePreset document outside data.style-* is rejected", () => {
  const preset = structuredClone(dioramaPreset);
  const error = assertThrows(() =>
    loadDocument(format, documentOf("data.dusk", preset), { registry: null })
  );
  assertEquals(isToyArtError(error) && error.code, "TAE7201");
});

Deno.test("style rules a field schema cannot express are reported under preset.", () => {
  const preset = structuredClone(dioramaPreset) as unknown as Record<string, unknown>;
  const camera = preset.camera as Record<string, unknown>;
  camera.near = 500;
  camera.far = 1;
  const error = assertThrows(() =>
    loadDocument(format, documentOf("data.style-broken", preset), { registry: null })
  );
  const problems = (error as { readonly problems?: readonly { readonly path: string }[] })
    .problems ?? [];
  assertEquals(problems.some((problem) => problem.path.startsWith("preset.camera")), true);
});
