/**
 * The `@font-face` rules of the bundled fonts (UI-20, M22 contract §4.2, §4.3): one rule per
 * vendored subset with its `unicode-range` (the browser fetches a subset only when a glyph needs
 * it) and `font-display: swap`, plus one `"<Family> Fallback"` face on local system fonts, scaled
 * by the generated metrics so swapping in the web font does not move text.
 *
 * Shared by `ui.fonts` (Player roles) and the Studio Theme (Inter, JetBrains Mono).
 *
 * @module
 */

import { FONT_FALLBACK_METRICS } from "./font_metrics.g.ts";
import type { FallbackKind, FontFaceFile } from "./font_types.ts";

/** The `local()` sources of a fallback face (§4.3). */
const FALLBACK_SOURCES: Readonly<Record<FallbackKind, readonly string[]>> = {
  sans: ["Arial", "Helvetica", "Liberation Sans", "Arimo"],
  mono: ["Courier New", "Liberation Mono", "Cousine"],
};

/** The `@font-face` rule of one vendored file. */
export function fontFaceRule(file: FontFaceFile): string {
  return `@font-face { font-family: "${file.family}"; src: url("${file.url}") format("woff2"); ` +
    `font-weight: ${file.weight}; font-style: normal; font-display: swap; ` +
    `unicode-range: ${file.unicodeRange}; }\n`;
}

/** The `"<Family> Fallback"` rule of a family; empty when the family has no metrics. */
export function fallbackFaceRule(family: string): string {
  const metrics = FONT_FALLBACK_METRICS[family];
  if (metrics === undefined) return "";
  const sources = FALLBACK_SOURCES[metrics.fallback].map((name) => `local("${name}")`).join(", ");
  return `@font-face { font-family: "${family} Fallback"; src: ${sources}; ` +
    `size-adjust: ${metrics.sizeAdjust}%; ascent-override: ${metrics.ascentOverride}%; ` +
    `descent-override: ${metrics.descentOverride}%; line-gap-override: ${metrics.lineGapOverride}%; }\n`;
}

/** Every rule of `families` from `files`: their fallback faces first, then one rule per file. */
export function fontFacesCss(files: readonly FontFaceFile[], families: readonly string[]): string {
  let css = "";
  for (const family of families) css += fallbackFaceRule(family);
  for (const file of files) if (families.includes(file.family)) css += fontFaceRule(file);
  return css;
}
