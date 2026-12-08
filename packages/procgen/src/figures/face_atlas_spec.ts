/**
 * Face Decal expressions (M21 contract §15.4): the cells of a Toy Figure's face atlas, in atlas
 * order (4 × 2 cells; the eighth is spare).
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
