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
 * A mutable key direction for per-Frame checks: an instance of its own class, because the shared
 * `{ x, y, z }` literal map may hold tagged fields, where every double store boxes (M21 I7).
 */
export class KeyDirectionValue implements KeyDirection {
  x = 0.5;
  y = 0.5;
  z = 0.5;
  constructor(x: number, y: number, z: number) {
    this.x = x;
    this.y = y;
    this.z = z;
  }
}

/**
 * Whether the key light now pointing along `current` has turned more than
 * {@link IMPOSTOR_REBAKE_DEG} from `baked`. A zero direction never asks for a re-bake.
 */
export function impostorsNeedRebake(baked: KeyDirection, current: KeyDirection): boolean {
  // Math.sqrt, not Math.hypot: the hypot builtin boxes its arguments, per Frame (M21 I7).
  const lengths = Math.sqrt(baked.x * baked.x + baked.y * baked.y + baked.z * baked.z) *
    Math.sqrt(current.x * current.x + current.y * current.y + current.z * current.z);
  if (!(lengths > 0)) return false;
  const cos = (baked.x * current.x + baked.y * current.y + baked.z * current.z) / lengths;
  return cos < REBAKE_COS;
}
