/**
 * When Impostors re-bake (REN-39; M21 contract §13): their shading is baked into the atlas, so
 * the atlas is rendered again when the Mood's key light direction has turned more than
 * {@link IMPOSTOR_REBAKE_DEG} from the direction it was baked under. Pure and allocation-free.
 *
 * @module
 */

/** Key light turn that triggers a re-bake, degrees. */
export const IMPOSTOR_REBAKE_DEG = 15;

const REBAKE_COS = Math.cos((IMPOSTOR_REBAKE_DEG * Math.PI) / 180);

/** A direction (need not be normalised). */
export interface KeyDirection {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Whether the key light now pointing along `current` has turned more than
 * {@link IMPOSTOR_REBAKE_DEG} from `baked`. A zero direction never asks for a re-bake.
 */
export function impostorsNeedRebake(baked: KeyDirection, current: KeyDirection): boolean {
  const lengths = Math.hypot(baked.x, baked.y, baked.z) *
    Math.hypot(current.x, current.y, current.z);
  if (!(lengths > 0)) return false;
  const cos = (baked.x * current.x + baked.y * current.y + baked.z * current.z) / lengths;
  return cos < REBAKE_COS;
}
