/**
 * When the key light asks Impostors to re-bake (REN-39; M21 contract §13): the key light's
 * direction in the Mood's own frame (`KEY_MOOD_DIRECTION_USER_DATA` on the rig's key light, the
 * camera yaw left out) is compared with the direction recorded at the last re-bake. A camera-space
 * key turns with the camera, so comparing the world direction made every orbit past ~26° of yaw
 * invalidate every species on every Frame; the Mood's frame only turns when the style does.
 *
 * The target is recorded when the watch asks for a re-bake, not when the bake lands, so one turn
 * asks exactly once. Three-free and allocation-free.
 *
 * @module
 */

import {
  impostorsNeedRebake,
  type KeyDirection,
  KeyDirectionValue,
} from "../../impostors/impostor_rebake.ts";

/** Watches one key light's Mood-frame direction (see the module doc). */
export class ImpostorKeyWatch {
  /** An own-class record: no boxed double stores (M21 I7). */
  readonly #recorded = new KeyDirectionValue(0, 0, 0);
  #seen = false;

  /**
   * True when `mood` turned more than `IMPOSTOR_REBAKE_DEG` from the recorded direction; then
   * records it. The first direction seen is recorded without a re-bake (nothing is baked yet); a
   * zero direction (no style written yet) is ignored.
   */
  check(mood: KeyDirection): boolean {
    if (mood.x === 0 && mood.y === 0 && mood.z === 0) return false; // no key yet
    if (this.#seen && !impostorsNeedRebake(this.#recorded, mood)) return false;
    const rebake = this.#seen;
    this.#seen = true;
    this.#recorded.x = mood.x;
    this.#recorded.y = mood.y;
    this.#recorded.z = mood.z;
    return rebake;
  }
}
