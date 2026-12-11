/**
 * The Style Preset schema in core `field.*` terms (STY-01). It drives validation, the Style Vector
 * layout (M03 §4.1), the generated JSON Schema (`schemas/style-preset.schema.json`, written by
 * `tools/schemas.ts` through `deno task codegen`) and, later, the editor's
 * style inspector. The section schemas live in `schema/*.ts`.
 *
 * The schema is declared with `satisfies Fields` (never annotated `: Fields`, which would erase its
 * literal type). {@link StylePresetSchemaMatchesType} proves at compile time that
 * `FieldsData<typeof stylePresetFields>` equals `StylePreset` exactly, so the type and the schema
 * can never drift apart.
 *
 * Ranges are hard limits (values outside them make no sense to the renderer). The narrower art
 * direction ranges in docs/art-style/*.md are guidance, not validation.
 *
 * @module
 */

import { field, type Fields, type FieldsData } from "@toyart/core";
import { MATERIAL_FAMILIES } from "./families.ts";
import { animationFields } from "./schema/animation.ts";
import { cameraFields } from "./schema/camera.ts";
import { lightingFields } from "./schema/lighting.ts";
import { audioFields, livingFields, uiFields, vfxFields } from "./schema/living_vfx_audio_ui.ts";
import { materialFamilyFields } from "./schema/materials.ts";
import { outlineFields, rimFields } from "./schema/outline_rim.ts";
import { paletteFields } from "./schema/palette.ts";
import { postFields } from "./schema/post.ts";
import { lightingMoodFields } from "./schema/moods.ts";
import { shadingFields } from "./schema/shading.ts";
import { shaftFields } from "./schema/shafts.ts";
import { fogFields, parallaxFields, skyFields } from "./schema/sky_fog_parallax.ts";
import type { StylePreset } from "./style_preset.ts";

/** Schema of a Style Preset (core field.*). */
export const stylePresetFields = {
  id: field.string({
    default: "diorama",
    maxLength: 64,
    doc: '"diorama", "storybook" or a custom id.',
  }),
  version: field.literal(4, {
    doc:
      "Shape version; bumped on breaking changes (2: Audio Feel v2, M14; 3: Lighting Moods, M21; 4: UI sound roles, M22).",
  }),
  mood: field.string({
    default: "default",
    maxLength: 64,
    doc: "Active Lighting Mood id; must be a key of moods.",
  }),
  moods: field.record(field.object(lightingMoodFields, { doc: "One Lighting Mood." }), {
    doc: "Named Lighting Moods (light-related overrides only); at least one.",
  }),
  palette: field.object(paletteFields, { doc: "Named colors." }),
  lighting: field.object(lightingFields, { doc: "Light rig and shadows." }),
  shading: field.object(shadingFields, { doc: "Diffuse model." }),
  materials: field.record(field.object(materialFamilyFields, { doc: "One material family." }), {
    keys: MATERIAL_FAMILIES,
    doc: "Per-family shading values (principles.md §5).",
  }),
  outline: field.object(outlineFields, { doc: "Inverted-hull outlines." }),
  rim: field.object(rimFields, { doc: "Fresnel rim light." }),
  post: field.object(postFields, { doc: "Post effects." }),
  camera: field.object(cameraFields, { doc: "Camera rig." }),
  animation: field.object(animationFields, { doc: "Motion feel." }),
  living: field.object(livingFields, { doc: "Living props." }),
  vfx: field.object(vfxFields, { doc: "Particle defaults." }),
  audio: field.object(audioFields, { doc: "Audio feel." }),
  ui: field.object(uiFields, { doc: "UI tokens." }),
  sky: field.object(skyFields, { doc: "Sky gradient, sun disc and clouds." }),
  fog: field.object(fogFields, { doc: "Distance and height fog." }),
  parallax: field.object(parallaxFields, { doc: "Side-scroller Parallax Layer looks." }),
  shafts: field.object(shaftFields, { doc: "Light shafts: god rays and Shaft Cards." }),
} satisfies Fields;

/**
 * Recursively flattens intersections and mapped types so two structurally identical types compare
 * equal with {@link Equals}. Unions distribute; tuples stay tuples.
 */
export type Normalize<T> = T extends readonly unknown[] ? { [K in keyof T]: Normalize<T[K]> }
  : T extends object ? { [K in keyof T]: Normalize<T[K]> }
  : T;

/**
 * Exact type equality (also sensitive to optional and readonly modifiers), unlike two-way
 * assignability, which ignores a missing optional property.
 */
export type Equals<A, B> = (<T>() => T extends Normalize<A> ? 1 : 2) extends
  (<T>() => T extends Normalize<B> ? 1 : 2) ? true : false;

/** Compiles only when given `true`. */
export type Assert<T extends true> = T;

/**
 * Compile-time proof that the schema describes exactly `StylePreset`. If this line fails to
 * compile, the schema and `style_preset.ts` disagree; fix whichever is wrong.
 */
export type StylePresetSchemaMatchesType = Assert<
  Equals<FieldsData<typeof stylePresetFields>, StylePreset>
>;
