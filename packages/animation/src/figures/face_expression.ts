/**
 * Visual Component `toyFigureFace` (M21 contract §15.4): the current expression of a Toy Figure's
 * Face Decal, written by `faceExpressionSystem` (stream F) and read by render as a uniform cell
 * index.
 *
 * Animation imports only core, style and assets, so the expression list repeats procgen's
 * `FACE_EXPRESSIONS` in the same order; `packages/engine/src/figures/figure_lists_test.ts` keeps
 * them equal.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** The face expressions, in atlas cell order (procgen's `FACE_EXPRESSIONS`). */
export const TOY_FIGURE_FACE_EXPRESSIONS = Object.freeze(
  ["neutral", "blink", "happy", "hurt", "surprised", "talkA", "talkB"] as const,
);

/** Current expression of a Toy Figure's face. */
export const ToyFigureFace = defineComponent("toyFigureFace", {
  doc: "Current expression of a Toy Figure's Face Decal (ANI-16).",
  visual: true,
  fields: {
    expression: field.enum([...TOY_FIGURE_FACE_EXPRESSIONS], {
      default: "neutral",
      doc: "The shown face expression.",
    }),
    holdS: field.number({
      default: 0,
      min: 0,
      unit: "s",
      runtime: true,
      doc: "State: seconds the current expression still holds.",
    }),
    blinkSeed: field.integer({ default: 0, min: 0, doc: "Seed of the 2–5 s blink rhythm." }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    toyFigureFace: ComponentData<typeof ToyFigureFace>;
  }
}
