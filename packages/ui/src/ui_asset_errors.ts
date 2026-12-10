/**
 * The bundled font and icon codes of `@toyart/ui` (UI-20, UI-21, M22 contract §4.4, §5.3, §20):
 * TAE2026 when a font file fails to load and TAE2027 for an unknown icon name. Raised only by
 * the font loader and `<toy-icon>`, so the catalog lives apart from `ui_errors.ts` (like the M18
 * and M21 catalogs) and `tools/catalog.ts` adds it to the engine catalog. Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const uiAssetErrorTemplates = {
  fontFileFailed: /* @__PURE__ */ errorTemplate<{ file: string; role: string; reason: string }>()({
    code: "TAE2026",
    title: "Font file failed to load",
    level: "warn",
    what: (p) =>
      `The ${p.role} font file ${p.file} did not load (${p.reason}); its fallback face stays in use.`,
    why: () =>
      "Every bundled family has a metric-matched fallback face, so text keeps its size and layout without the file; it only looks plainer.",
    fix: () =>
      "Check that the built assets include the font (packages/ui/assets/fonts/) and that the server sends it; the network panel shows the failed request.",
  }),
  unknownIcon: /* @__PURE__ */ errorTemplate<{ name: string; nearest: string | null }>()({
    code: "TAE2027",
    title: "Unknown icon name",
    level: "warn",
    what: (p) =>
      `There is no icon "${p.name}"${
        p.nearest === null ? "" : `; did you mean "${p.nearest}"`
      }? Nothing is drawn.`,
    why: () =>
      "Icons come from the sprite toy-icons.svg; ICON_NAMES lists every name it holds (tools/ui/icons.json).",
    fix: () =>
      "Use a name from ICON_NAMES, or add the icon to tools/ui/icons.json and run deno task ui:vendor.",
  }),
} as const;

/** Typed factories for the font and icon codes. */
export const uiAssetErrors = defineErrors(uiAssetErrorTemplates);
