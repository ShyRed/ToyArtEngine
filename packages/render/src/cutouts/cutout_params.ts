/**
 * Paper Cutout numbers (REN-14, M03 contract §9.1): edge thickness, edge band color, outline color
 * and width. Pure; the toy cutout graphs evaluate the same color math in TSL.
 *
 * - Edge thickness (principles.md §5.2): 0.03 m for cards up to 3 m tall, else 1 % of the height;
 *   an authored `edgeThickness` > 0 wins.
 * - Edge band and side walls: the front color with OKLab `L + 0.10` and chroma × 0.5 (lighter,
 *   paler paper core).
 * - Outline: front `L × 0.55` with the hue pulled halfway toward the palette ink, never darker than
 *   L 0.22 (no pure black, checklist item 4); width in px at 1080 p, 1 px floor.
 *
 * @module
 */

/** Width of the lighter edge band inside the outline, in meters (the inset ring, §9.1). */
export const CUTOUT_EDGE_BAND_M = 0.003;
/** Smallest card side; `paperCutout.size` components below it are clamped. */
export const CUTOUT_MIN_SIZE_M = 0.01;
/** Auto edge thickness for cards up to {@link CUTOUT_THICK_CARD_HEIGHT_M} tall. */
export const CUTOUT_DEFAULT_THICKNESS_M = 0.03;
/** Taller cards get 1 % of their height as edge thickness. */
export const CUTOUT_THICK_CARD_HEIGHT_M = 3;
/** Lightness added to the edge band and side walls (OKLab). */
export const CUTOUT_EDGE_LIGHTNESS = 0.1;
/** Chroma factor of the edge band and side walls. */
export const CUTOUT_EDGE_CHROMA = 0.5;
/** Lightness factor of the outline. */
export const CUTOUT_OUTLINE_LIGHTNESS = 0.55;
/** How far the outline hue moves toward the ink color (0 = front hue, 1 = ink hue). */
export const CUTOUT_OUTLINE_INK_PULL = 0.5;
/** No outline is darker than this OKLab lightness. */
export const CUTOUT_OUTLINE_MIN_LIGHTNESS = 0.22;
/** The reference viewport height of outline widths. */
const REFERENCE_HEIGHT_PX = 1080;

/** An OKLab color (L, a, b) written in place. */
export interface OklabColor {
  l: number;
  a: number;
  b: number;
}

/** The edge thickness of a card `height` meters tall (`authored` 0 = auto). */
export function cutoutEdgeThickness(height: number, authored: number): number {
  if (authored > 0) return authored;
  return height <= CUTOUT_THICK_CARD_HEIGHT_M ? CUTOUT_DEFAULT_THICKNESS_M : 0.01 * height;
}

/** The edge band and side wall color of a card whose front is `front` (OKLab). */
export function cutoutEdgeColor(front: Readonly<OklabColor>, out: OklabColor): OklabColor {
  out.l = Math.min(1, front.l + CUTOUT_EDGE_LIGHTNESS);
  out.a = front.a * CUTOUT_EDGE_CHROMA;
  out.b = front.b * CUTOUT_EDGE_CHROMA;
  return out;
}

/** The outline color of a card: darker front, hue halfway to `ink`, never below L 0.22. */
export function cutoutOutlineColor(
  front: Readonly<OklabColor>,
  ink: Readonly<OklabColor>,
  out: OklabColor,
): OklabColor {
  out.l = Math.max(CUTOUT_OUTLINE_MIN_LIGHTNESS, front.l * CUTOUT_OUTLINE_LIGHTNESS);
  out.a = front.a + (ink.a - front.a) * CUTOUT_OUTLINE_INK_PULL;
  out.b = front.b + (ink.b - front.b) * CUTOUT_OUTLINE_INK_PULL;
  return out;
}

/** The outline width in px on a viewport `viewportHeight` px tall: 1080 p width scaled, 1 px floor; 0 = none. */
export function cutoutOutlineWidthPx(outlinePx: number, viewportHeight: number): number {
  if (outlinePx <= 0) return 0;
  return Math.max(1, (outlinePx * viewportHeight) / REFERENCE_HEIGHT_PX);
}

/** A `paperCutout.size` component clamped to {@link CUTOUT_MIN_SIZE_M}. */
export function clampCutoutSize(value: number): number {
  return Math.max(CUTOUT_MIN_SIZE_M, value);
}
