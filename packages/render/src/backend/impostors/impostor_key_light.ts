/**
 * The key light Impostors are baked under (REN-39; M21 contract §13): the lighting rig's key light
 * (`toyart:keyLight`, found in the scene), its current world direction for the bake, and an
 * {@link ImpostorKeyWatch} over its Mood-frame direction (`KEY_MOOD_DIRECTION_USER_DATA`) that
 * says when every species re-bakes.
 *
 * - Implementation note (N, review fix): the re-bake compares the key in the Mood's own frame, not
 *   the world: a camera-space key (both shipped presets) turns with the camera yaw, which made an
 *   orbit past ~26° invalidate every species on every Frame without a re-bake ever landing. A bake
 *   uses the key as the meshes see it at that moment; turning the camera alone never re-bakes.
 *
 * @module
 */

import { KeyDirectionValue } from "../../impostors/impostor_rebake.ts";
import type { Any } from "../grass/grass_material.ts";
import { KEY_MOOD_DIRECTION_USER_DATA } from "../lighting_rig.ts";
import type { ImpostorLight } from "./impostor_baker.ts";
import { ImpostorKeyWatch } from "./impostor_key_watch.ts";

/** The light without the rig's key light: a soft top light. */
const FALLBACK_LIGHT: ImpostorLight = {
  direction: { x: -0.4, y: -1, z: -0.3 },
  color: 0xffffff,
  intensity: 2,
  ambient: 1,
};

/** The key light of one scene (see the module doc). */
export class ImpostorKeyLight {
  readonly #scene: Any;
  readonly #watch = new ImpostorKeyWatch();
  /** The direction the key travels now (towards the ground), world space (no boxed stores, I7). */
  readonly #direction = new KeyDirectionValue(0, -1, 0);
  #object: Any = null;

  constructor(scene: Any) {
    this.#scene = scene;
  }

  /** Reads the key light; true when its Mood-frame direction asks every species to re-bake. */
  update(): boolean {
    const key = this.#keyObject();
    if (key === null) return false;
    this.#direction.x = key.target.position.x - key.position.x;
    this.#direction.y = key.target.position.y - key.position.y;
    this.#direction.z = key.target.position.z - key.position.z;
    const mood = key.userData?.[KEY_MOOD_DIRECTION_USER_DATA];
    return this.#watch.check(mood ?? this.#direction);
  }

  /** The light a bake now uses (a soft top light without the rig's key light). */
  light(): ImpostorLight {
    const key = this.#keyObject();
    if (key === null) return FALLBACK_LIGHT;
    return { direction: this.#direction, color: key.color, intensity: key.intensity, ambient: 1 };
  }

  /** The rig's key light (found once; found again after it left the scene). */
  #keyObject(): Any {
    if (this.#object === null || this.#object.parent === null) {
      this.#object = this.#scene.getObjectByName?.("toyart:keyLight") ?? null;
    }
    return this.#object;
  }
}
