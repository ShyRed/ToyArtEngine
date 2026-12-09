/**
 * The Impostor cross-fade (REN-39; M21 contract §13): beyond `impostorDistanceM ×
 * drawDistanceScale` an instance moves from its mesh batch to its species' card batch; over the
 * next {@link IMPOSTOR_FADE_M} m both draw with complementary screen-door dither, so every pixel
 * shows exactly one of them (no transparency, no sort, no pop). Pure and allocation-free: the
 * batches use it on the CPU to pick which instances go where, and the shaders do the same
 * comparison per pixel against a screen-space dither value.
 *
 * @module
 */

import { IMPOSTOR_FADE_M } from "./impostor_types.ts";

/** Where an instance draws this Frame. */
export const ImpostorDraw = {
  /** Only the mesh (nearer than the fade band). */
  mesh: 0,
  /** Both, dithered against each other (inside the band). */
  both: 1,
  /** Only the card (past the band). */
  card: 2,
} as const;

/** One of {@link ImpostorDraw}. */
export type ImpostorDraw = typeof ImpostorDraw[keyof typeof ImpostorDraw];

/** The Impostor distance of a Quality, m. */
export function impostorStartM(
  quality: { readonly impostorDistanceM: number; readonly drawDistanceScale: number },
): number {
  return quality.impostorDistanceM * quality.drawDistanceScale;
}

/**
 * The card's share 0 … 1 at `distance` from the camera when the fade starts at `startM`: 0 up to
 * the start, rising linearly over {@link IMPOSTOR_FADE_M}, 1 beyond.
 */
export function impostorFade(distance: number, startM: number): number {
  const t = (distance - startM) / IMPOSTOR_FADE_M;
  return t <= 0 ? 0 : t >= 1 ? 1 : t;
}

/**
 * The card share every ready instance gets in the Level warm-up's hidden Frames (M21 §9.1 step 5):
 * inside the fade band, so its card and its dithered mesh both draw and their pipelines compile
 * then, even when no instance is beyond the Impostor distance at the start.
 */
export const IMPOSTOR_WARM_UP_FADE = 0.5;

/**
 * The card share of an instance this Frame: {@link impostorFade} in play, and
 * {@link IMPOSTOR_WARM_UP_FADE} at any distance during the warm-up's hidden Frames.
 */
export function impostorFrameFade(distance: number, startM: number, warmUp: boolean): number {
  return warmUp ? IMPOSTOR_WARM_UP_FADE : impostorFade(distance, startM);
}

/** Which batches draw an instance whose card share is `fade`. */
export function impostorDraw(fade: number): ImpostorDraw {
  return fade <= 0 ? ImpostorDraw.mesh : fade >= 1 ? ImpostorDraw.card : ImpostorDraw.both;
}

/**
 * The screen-door test of one pixel: with the pixel's dither value `dither` in [0, 1), the card
 * covers it when `dither < fade`, the mesh when not. Exactly one of the two is true for every
 * pixel, so the two dithers are complementary.
 */
export function impostorCardCovers(dither: number, fade: number): boolean {
  return dither < fade;
}

/** The mesh side of {@link impostorCardCovers}. */
export function impostorMeshCovers(dither: number, fade: number): boolean {
  return !(dither < fade);
}

/**
 * The 4 × 4 ordered (Bayer) dither value of pixel (`x`, `y`) in [0, 1), the pattern both shaders
 * use so a fading pair covers every pixel exactly once.
 */
export function impostorDither(x: number, y: number): number {
  return BAYER_4[(y & 3) * 4 + (x & 3)] / 16;
}

const BAYER_4: readonly number[] = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
