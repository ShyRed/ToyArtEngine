/**
 * The mesh side of the Impostor cross-fade (REN-39; M21 contract §13, ADR 0127): over the
 * `IMPOSTOR_FADE_M` band a generated mesh covers only the pixels its species' card leaves free
 * (`impostorMeshCovers`), so mesh and card dither against each other and every pixel shows one
 * of them.
 *
 * Since M23 (§4.4, ADR 0142) the `generatedInstanced` kind reads the card share per instance from
 * the `ownerState` attribute (`owner_state_term.ts`): Impostor owners draw in Owner Batches, one
 * instance per owner. The `generated` kind keeps the M21 **per-object uniform** read from the drawn
 * object's `userData[IMPOSTOR_FADE_USER_DATA]` (0 or absent: the whole mesh), an
 * {@link ImpostorFadeValue} (a number also works). Both generated kinds always carry the mask, so a
 * fade changes an attribute or uniform value and never builds a pipeline (I2); every other kind
 * has no mask.
 *
 * The dither is the card's 4 × 4 Bayer value (`impostorDither`), computed arithmetically from the
 * pixel's bits so the graph needs no array uniform: `bayer4(x, y) = 4 · b2(x mod 2, y mod 2) +
 * b2(⌊x/2⌋ mod 2, ⌊y/2⌋ mod 2)` with `b2(x, y) = (2x + 3y) mod 4`.
 *
 * @module
 */

import type { TslNode } from "../three_types.ts";
import type { MaterialTermContext } from "./material_terms.ts";
import { ownerFadeNode } from "./owner_state_term.ts";

/** The `userData` key of a drawn object's card share 0 … 1 (absent = 0, the whole mesh). */
export const IMPOSTOR_FADE_USER_DATA = "toyartImpostorFade";

/**
 * The card share holder the Impostor renderer keeps in a mesh's `userData` and rewrites each
 * Frame. A holder, not a number: storing a fractional number into `userData` boxes it, an
 * allocation per fading mesh per Frame (M21 I7).
 */
export class ImpostorFadeValue {
  /** Card share 0 … 1. */
  value = 0;
}

/** What the per-object update hands the uniform's callback (three's `NodeFrame`). */
interface ObjectFrame {
  readonly object?: unknown;
}

/** The card share of a drawn object (0 when unset). Allocation-free. */
export function objectImpostorFade(frame: ObjectFrame): number {
  const object = frame.object as { readonly userData?: Record<string, unknown> } | null;
  const value = object?.userData?.[IMPOSTOR_FADE_USER_DATA];
  if (value instanceof ImpostorFadeValue) return value.value;
  return typeof value === "number" ? value : 0;
}

/** True for the graph kinds that carry the mesh-side mask (the generated kinds). */
export function hasImpostorFadeMask(kind: string): boolean {
  return kind === "generated" || kind === "generatedInstanced";
}

/** `(2x + 3y) mod 4` of one bit pair: the 2 × 2 Bayer level. */
function bayer2(x: number, y: number): number {
  return (2 * x + 3 * y) % 4;
}

/** The 4 × 4 Bayer level 0 … 15 of pixel (x, y) by the arithmetic the shader uses. */
export function bayer4Level(x: number, y: number): number {
  const px = x & 3, py = y & 3;
  return 4 * bayer2(px & 1, py & 1) + bayer2(px >> 1, py >> 1);
}

/** The mask node of a graph (true = the mesh covers the pixel), or null for other kinds. */
export function impostorFadeMask(context: MaterialTermContext): TslNode | null {
  const { key, tsl } = context;
  if (!hasImpostorFadeMask(key.kind)) return null;
  const { floor, fract, screenCoordinate } = tsl;
  const fade = key.kind === "generatedInstanced"
    ? ownerFadeNode(tsl)
    : tsl.uniform(0).onObjectUpdate(objectImpostorFade);
  // x mod 4 as floats: exact, since every step divides by a power of two.
  const pixel = fract(floor(screenCoordinate.xy).div(4)).mul(4);
  const low = fract(pixel.div(2)).mul(2);
  const high = floor(pixel.div(2));
  const b2 = (bits: TslNode) => fract(bits.x.mul(2).add(bits.y.mul(3)).div(4)).mul(4);
  const dither = b2(low).mul(4).add(b2(high)).div(16);
  // impostorMeshCovers: !(dither < fade).
  return dither.greaterThanEqual(fade);
}
