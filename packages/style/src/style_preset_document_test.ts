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
  return { type: "stylePreset", formatVersion: 1, id, preset };
}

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
