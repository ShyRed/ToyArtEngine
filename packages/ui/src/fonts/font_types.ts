/**
 * Types of the bundled fonts (UI-20, M22 contract §4.2, §4.3). The tables themselves are generated
 * by `deno task ui:vendor` into `font_faces.g.ts`, `studio_font_faces.g.ts` and
 * `font_metrics.g.ts`, which import these types.
 *
 * @module
 */

/**
 * What a font is used for: `display` (titles) and `body` (Nunito), `readable` (Atkinson
 * Hyperlegible Next, the readable-font setting), `ui` (Inter) and `mono` (JetBrains Mono) in the
 * Studio Theme.
 */
export type FontRole = "display" | "body" | "readable" | "ui" | "mono";

/** One vendored WOFF2 file: one subset of one family on the weight axis, normal style. */
export interface FontFaceFile {
  /** The CSS family name, e.g. `"Nunito"`. */
  readonly family: string;
  /** The subset, e.g. `"latin"` or `"cyrillic-ext"`. */
  readonly subset: string;
  /** The file's URL: a `new URL` of a literal `../../assets/fonts/` path and `import.meta.url`. */
  readonly url: string;
  /** The `unicode-range` of the subset, from the package's CSS. */
  readonly unicodeRange: string;
  /** The `font-weight` range of the variable font, e.g. `"200 1000"`, from the package's CSS. */
  readonly weight: string;
  /** True for the Latin subset: preloaded. */
  readonly preload: boolean;
}

/** Which local system fonts a `"<Family> Fallback"` face uses. */
export type FallbackKind = "sans" | "mono";

/**
 * The descriptors of a family's `"<Family> Fallback"` face, as percentages: the fallback
 * (Arial, or Courier New for mono) scaled to take the same room as the web font.
 */
export interface FontFallbackMetrics {
  /** `local()` sources: Arial and its metric clones, or Courier New and its clones. */
  readonly fallback: FallbackKind;
  /** `size-adjust` in %. */
  readonly sizeAdjust: number;
  /** `ascent-override` in %. */
  readonly ascentOverride: number;
  /** `descent-override` in %. */
  readonly descentOverride: number;
  /** `line-gap-override` in %. */
  readonly lineGapOverride: number;
}
