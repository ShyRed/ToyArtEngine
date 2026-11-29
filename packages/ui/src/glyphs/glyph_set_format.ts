/**
 * Glyph Sets (INP-08, M05 contract §9.2): replaceable `glyphSet` v1 Data Documents
 * (`*.glyphs.json`, `data.glyphs-*`) holding structured Glyph descriptions keyed by control id.
 * Never markup: shapes are validated path data rendered with `createElementNS` (I10).
 *
 * @module
 */

import { defineDocumentFormat, type DocumentFormat } from "@toyart/assets";
import { field, type ValidationProblem } from "@toyart/core";
import { parseBindingString } from "@toyart/input";

/** A Glyph as data: never markup. */
export type GlyphDescription =
  | { readonly kind: "key"; readonly label: string }
  | { readonly kind: "face"; readonly position: "south" | "east" | "west" | "north" }
  | { readonly kind: "text"; readonly label: string }
  | {
    readonly kind: "shape";
    readonly viewBox: readonly [number, number, number, number];
    readonly paths: readonly { readonly d: string; readonly role: "fg" | "bg" | "accent" }[];
  };

/** A Glyph Set document. */
export interface GlyphSetDocument {
  readonly type: "glyphSet";
  readonly formatVersion: 1;
  readonly id: string;
  readonly doc?: string;
  /** Keyed by control id (`formatBinding` of a non-composite Binding) or "WASD" / "Arrows". */
  readonly glyphs: Readonly<Record<string, GlyphDescription>>;
}

/** Allowed SVG path data (commands, numbers, separators). */
export const GLYPH_PATH_DATA: RegExp = /^[MmLlHhVvCcSsQqTtAaZz0-9 ,.eE+-]{1,4096}$/;
/** Most paths per shape. */
const MAX_PATHS = 16;
/** Longest label (characters). */
const MAX_LABEL = 12;

/** True for a control id a Glyph Set may describe (a non-composite Binding string). */
function isControlId(key: string): boolean {
  try {
    return typeof parseBindingString(key) === "string";
  } catch {
    return false;
  }
}

function checkGlyph(key: string, glyph: GlyphDescription, problems: ValidationProblem[]): void {
  const path = `glyphs.${key}`;
  if (!isControlId(key)) problems.push({ path, message: "not a known control id" });
  if (glyph.kind === "key" || glyph.kind === "text") {
    const length = [...glyph.label].length;
    if (length < 1 || length > MAX_LABEL) {
      problems.push({ path: `${path}.label`, message: `1 to ${MAX_LABEL} characters` });
    }
  }
  if (glyph.kind !== "shape") return;
  const box = glyph.viewBox;
  if (box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) {
    problems.push({
      path: `${path}.viewBox`,
      message: "four finite numbers with positive width and height",
    });
  }
  if (glyph.paths.length > MAX_PATHS) {
    problems.push({ path: `${path}.paths`, message: `at most ${MAX_PATHS} paths` });
  }
  glyph.paths.forEach((entry, i) => {
    if (!GLYPH_PATH_DATA.test(entry.d)) {
      problems.push({
        path: `${path}.paths[${i}].d`,
        message: "SVG path commands and numbers only",
      });
    }
  });
}

/** type "glyphSet", formatVersion 1, assetType "data", fileSuffix ".glyphs.json". Registered by the ui Plugin. */
export const glyphSetFormat: DocumentFormat<GlyphSetDocument> = defineDocumentFormat<
  GlyphSetDocument
>({
  type: "glyphSet",
  formatVersion: 1,
  doc:
    "A Glyph Set: structured Glyph descriptions (keycaps, face positions, path shapes) per control id.",
  assetType: "data",
  fileSuffix: ".glyphs.json",
  fields: {
    doc: field.optional(field.string({ maxLength: 2000, doc: "What the set is for." })),
    glyphs: field.record(
      field.variant("kind", {
        key: { label: field.string({ maxLength: 64, doc: "Keycap label (1-12 characters)." }) },
        face: { position: field.enum(["south", "east", "west", "north"]) },
        text: { label: field.string({ maxLength: 64, doc: "Text label (1-12 characters)." }) },
        shape: {
          viewBox: field.list(field.number(), { maxLength: 4, doc: "minX, minY, width, height." }),
          paths: field.list(
            field.object({
              d: field.string({ maxLength: 4096, doc: "SVG path data (commands and numbers)." }),
              role: field.enum(["fg", "bg", "accent"]),
            }),
            { maxLength: MAX_PATHS },
          ),
        },
      }, { default: "key", doc: "One Glyph." }),
      { doc: "Glyph per control id." },
    ),
  },
  migrations: [],
  validate(body, _ctx, problems) {
    for (const [key, glyph] of Object.entries(body.glyphs)) checkGlyph(key, glyph, problems);
  },
});
