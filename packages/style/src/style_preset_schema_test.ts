import { assert, assertEquals } from "@std/assert";
import { field, type FieldsData } from "@toyart/core";
import {
  type Assert,
  type Equals,
  stylePresetFields,
  type StylePresetSchemaMatchesType,
} from "./style_preset_schema.ts";
import { MATERIAL_FAMILIES } from "./families.ts";
import type { StylePreset } from "./style_preset.ts";

// Compile-time: the schema's data type equals StylePreset in both directions (exact equality).
const schemaMatches: StylePresetSchemaMatchesType = true;
type SchemaData = FieldsData<typeof stylePresetFields>;
const presetIsSchemaData: Assert<Equals<StylePreset, SchemaData>> = true;

// Compile-time: the equality check rejects every kind of drift.
const { audio: _audio, ...withoutAudio } = stylePresetFields;
// @ts-expect-error a missing section is caught
const missingSection: Assert<Equals<FieldsData<typeof withoutAudio>, StylePreset>> = true;

const extraField = { ...stylePresetFields, extra: field.number() };
// @ts-expect-error an extra field is caught
const extraSection: Assert<Equals<FieldsData<typeof extraField>, StylePreset>> = true;

const requiredBack = {
  ...stylePresetFields,
  lighting: field.object({
    ...stylePresetFields.lighting.fields,
    back: stylePresetFields.lighting.fields.back.field,
  }),
};
// @ts-expect-error an optional field made required is caught
const optionalMismatch: Assert<Equals<FieldsData<typeof requiredBack>, StylePreset>> = true;

const { sheen: _sheen, ...familyWithoutSheen } = stylePresetFields.materials.value.fields;
const withoutOptionalSheen = {
  ...stylePresetFields,
  materials: field.record(field.object(familyWithoutSheen), { keys: MATERIAL_FAMILIES }),
};
// @ts-expect-error a missing optional field is caught (two-way assignability would miss it)
const missingOptional: Assert<Equals<FieldsData<typeof withoutOptionalSheen>, StylePreset>> = true;

const wrongKind = {
  ...stylePresetFields,
  ui: field.object({ ...stylePresetFields.ui.fields, fontBody: field.hex() }),
};
// @ts-expect-error a narrower field type (Hex instead of string) is caught
const wrongFieldType: Assert<Equals<FieldsData<typeof wrongKind>, StylePreset>> = true;

Deno.test("schema type equals StylePreset (compile-time assertions above)", () => {
  assert(schemaMatches && presetIsSchemaData);
  assert(missingSection && extraSection && optionalMismatch && missingOptional && wrongFieldType);
});

Deno.test("schema has one entry per StylePreset section", () => {
  assertEquals(Object.keys(stylePresetFields), [
    "id",
    "version",
    "mood",
    "moods",
    "palette",
    "lighting",
    "shading",
    "materials",
    "outline",
    "rim",
    "post",
    "camera",
    "animation",
    "living",
    "vfx",
    "audio",
    "ui",
    "sky",
    "fog",
    "parallax",
    "shafts",
  ]);
});

Deno.test("materials schema lists every material family", () => {
  assertEquals(stylePresetFields.materials.keys, MATERIAL_FAMILIES);
});

Deno.test("schema is plain JSON data", () => {
  const json = JSON.parse(JSON.stringify(stylePresetFields));
  assertEquals(json, stylePresetFields);
});

Deno.test("every field documents itself", () => {
  const undocumented: string[] = [];
  const visit = (value: unknown, path: string): void => {
    if (typeof value !== "object" || value === null) return;
    const record = value as Record<string, unknown>;
    if (typeof record.kind === "string" && record.kind !== "optional" && record.doc === undefined) {
      undocumented.push(path);
    }
    for (const [key, inner] of Object.entries(record)) visit(inner, `${path}.${key}`);
  };
  for (const [name, def] of Object.entries(stylePresetFields)) visit(def, name);
  // Variant case field maps are plain objects, not fields, so they carry no kind and no doc.
  assertEquals(undocumented, []);
});
