/**
 * The nav error catalog (M16 contract §10.2, §22): TAE7601. It lives apart from `world_errors.ts`
 * so the nav code stays tree-shaken out of Games that never import it (§2.3); `tools/catalog.ts`
 * adds it to the engine catalog. Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const navErrorTemplates = {
  navGridMismatch: /* @__PURE__ */ errorTemplate<{ problem: string }>()({
    code: "TAE7601",
    title: "Nav grid mismatch",
    level: "error",
    what: (p) => `The walkable grid was refused: ${p.problem}.`,
    why: () =>
      "Every grid of one Nav Map shares one cell size, and a grid needs a positive cell size, integer width and depth, and width × depth cells.",
    fix: () =>
      "Build grids with createWalkableGrid or walkableGridFromCritical at the map's cell size (Walkable Data uses 0.5 m by default).",
  }),
} as const;

/** Typed factories for every nav error. */
export const navErrors = defineErrors(navErrorTemplates);
