/**
 * Face Decal expressions and their atlas (M21 contract §15.4): the cells of a Toy Figure's face
 * atlas, in atlas order (4 × 2 cells; the eighth is spare), the cell size per figure detail, and
 * the cache key of one atlas. The pixels are painted by `face_atlas_paint.ts`.
 *
 * @module
 */

/** One face expression. */
export type FaceExpression =
  | "neutral"
  | "blink"
  | "happy"
  | "hurt"
  | "surprised"
  | "talkA"
  | "talkB";

/** Every face expression, in atlas cell order. */
export const FACE_EXPRESSIONS: readonly FaceExpression[] = Object.freeze([
  "neutral",
  "blink",
  "happy",
  "hurt",
  "surprised",
  "talkA",
  "talkB",
]);

/** Atlas columns and rows (cell i sits at column i % 4, row ⌊i / 4⌋). */
export const FACE_ATLAS_COLUMNS = 4;
export const FACE_ATLAS_ROWS = 2;

/** Cell size in pixels per figure detail 0–3 (contract: 64/128/128/256). */
export const FACE_ATLAS_CELL_PX: readonly number[] = Object.freeze([64, 128, 128, 256]);

/** Version of the face painting: part of every cache key; bump when the pixels change. */
export const FACE_ATLAS_VERSION = 1;

/** The face style a figure's atlas is painted from. */
export interface FaceStyle {
  readonly eyes: "dot" | "oval" | "button";
  readonly mouth: "smile" | "line" | "open";
}

/** The atlas cell index of `expression` (0–6). */
export function faceAtlasCell(expression: FaceExpression): number {
  return FACE_EXPRESSIONS.indexOf(expression);
}

/** The cell size of a figure detail (clamped to 0–3). */
export function faceAtlasCellPx(detail: number): number {
  const index = Math.min(FACE_ATLAS_CELL_PX.length - 1, Math.max(0, Math.round(detail)));
  return FACE_ATLAS_CELL_PX[index];
}

/** The Generation Cache key (namespace `bake`) of one atlas. */
export function faceAtlasCacheKey(face: FaceStyle, cellPx: number): string {
  return `face-atlas@${FACE_ATLAS_VERSION}:${face.eyes}:${face.mouth}:${cellPx}`;
}
