/**
 * The Toy Figure portrait code (UI-24, M22 contract §15.2, §20): TAE9053 when
 * `game.figures.portrait(entity)` is asked for an Entity without a `toyFigure` Component. Raised
 * only by the portrait code, so the catalog lives apart from `engine_errors.ts` and
 * `tools/catalog.ts` adds it to the engine catalog. Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const figureErrorTemplates = {
  portraitWithoutFigure: /* @__PURE__ */ errorTemplate<{ entity: number }>()({
    code: "TAE9053",
    title: "Portrait of an Entity without a Toy Figure",
    level: "error",
    what: (p) =>
      `game.figures.portrait(${p.entity}) was called, but Entity ${p.entity} has no toyFigure Component.`,
    why: () =>
      "A portrait renders the head of the Entity's Toy Figure (toyFigure@1); other Entities have no figure to frame.",
    fix: () =>
      "Pass the Entity that carries the toyFigure Component (a dialogue speaker's figure), or give the speaker a portrait image instead.",
  }),
} as const;

/** Typed factories for the Toy Figure portrait code. */
export const figureErrors = defineErrors(figureErrorTemplates);
