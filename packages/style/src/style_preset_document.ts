/**
 * The `stylePreset` Data Document format (EDT-16, M08 contract §15.1): a Style Preset saved by the
 * editor's "Save as Style Preset" as the `data` Asset `data.style-<name>`:
 *
 * ```json
 * { "type": "stylePreset", "formatVersion": 4, "id": "data.style-dusk", "preset": { ... } }
 * ```
 *
 * Format 2 (M14 §13) holds a Style Preset of `version` 2; documents of format 1 migrate on load
 * (`style_preset_migrations.ts`: the new Audio Feel fields get the Diorama values). Format 3
 * (M21 §4.3) holds a Style Preset of `version` 3; format 2 documents migrate on load (one empty
 * Lighting Mood, the new looks switched off). Format 4 (M22 §15.3) holds a Style Preset of
 * `version` 4; format 3 documents migrate on load (the UI sound roles get the engine defaults).
 *
 * At Game start and on document change the engine registers every loaded `data.style-*`
 * document's preset under its `preset.id`, so Levels can name it.
 *
 * The format object is written structurally: style imports only core (layering, M03 §16.4), so it
 * does not call `defineDocumentFormat` from `@toyart/assets`; the object has exactly the shape of a
 * `DocumentFormat<StylePresetDocument>` and passes that check (`style_preset_document_test.ts`).
 *
 * @module
 */

import { field, type Fields, type ValidationProblem } from "@toyart/core";
import type { StylePreset } from "./style_preset.ts";
import {
  STYLE_PRESET_DOCUMENT_MIGRATIONS,
  type StylePresetDocumentMigration,
} from "./style_preset_migrations.ts";
import { stylePresetFields } from "./style_preset_schema.ts";
import { styleRuleProblems } from "./validate_style_preset.ts";

/** The Asset ID prefix of saved Style Presets (`data.style-<name>`). */
export const STYLE_PRESET_DOCUMENT_PREFIX = "data.style-";

/** A saved Style Preset (the body plus the Data Document envelope). */
export interface StylePresetDocument {
  readonly $schema?: string;
  readonly type: "stylePreset";
  readonly formatVersion: 4;
  /** `data.style-<name>`. */
  readonly id: string;
  /** The complete preset; registered under `preset.id`. */
  readonly preset: StylePreset;
}

/**
 * The members of `@toyart/assets`' `DocumentFormat` this format uses (structurally identical, so it
 * is accepted wherever a `DocumentFormat<StylePresetDocument>` is expected).
 */
export interface StylePresetDocumentFormat {
  readonly type: "stylePreset";
  readonly formatVersion: 4;
  readonly doc: string;
  readonly assetType: "data";
  readonly fileSuffix: string;
  readonly fields: Fields;
  readonly migrations: readonly StylePresetDocumentMigration[];
  /** Style rules the field schema cannot express, and the `data.style-` id prefix. */
  validate(
    body: Readonly<StylePresetDocument>,
    ctx: unknown,
    problems: ValidationProblem[],
  ): void;
}

/** The `stylePreset` format (v3; see the module doc). */
export const stylePresetDocumentFormat: StylePresetDocumentFormat = {
  type: "stylePreset",
  formatVersion: 4,
  doc:
    "A Style Preset saved from the editor (data.style-<name>), registered under its preset.id at Game start.",
  assetType: "data",
  fileSuffix: ".stylepreset.json",
  fields: {
    preset: field.object(stylePresetFields, { doc: "The complete Style Preset." }),
  },
  migrations: STYLE_PRESET_DOCUMENT_MIGRATIONS,
  validate(body, _ctx, problems) {
    const id = (body as { readonly id?: unknown }).id;
    if (typeof id === "string" && !id.startsWith(STYLE_PRESET_DOCUMENT_PREFIX)) {
      problems.push({
        path: "id",
        message:
          `Saved Style Presets are data Assets named "${STYLE_PRESET_DOCUMENT_PREFIX}<name>".`,
        expected: `${STYLE_PRESET_DOCUMENT_PREFIX}<name>`,
        received: id,
      });
    }
    const preset = (body as { readonly preset?: unknown }).preset;
    if (typeof preset !== "object" || preset === null || Array.isArray(preset)) return;
    for (const problem of styleRuleProblems(preset as Record<string, unknown>)) {
      problems.push({ ...problem, path: `preset.${problem.path}` });
    }
  },
};
