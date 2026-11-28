/**
 * TAE2007 for the used camera (M02 contract §8.1, §8.4 step 6): `bounds` with `min > max` on some
 * axis, or `rigSettings` with `minPitchDeg > maxPitchDeg`, logs once per camera per change; the
 * invalid part is ignored (no bounds clamp; `resolveFollowSettings` falls back to the default pitch
 * range).
 *
 * The last checked values are kept per camera, so a steady state costs a few number comparisons
 * and allocates nothing; entries of despawned cameras are dropped when a new camera is checked.
 *
 * @module
 */

import { type EntityId, type EntityWith, getLogger, type World } from "@toyart/core";
import { renderErrors } from "../../render_errors.ts";

/** Checked values per camera: hasBounds, min xyz, max xyz, hasRigSettings, min pitch, max pitch. */
const CHECKED_VALUES = 10;

/** Remembers what was checked per camera and logs TAE2007 when a camera's settings change to invalid. */
export class CameraSettingsCheck {
  readonly #world: World;
  readonly #log = getLogger("render");
  readonly #checked = new Map<EntityId, Float64Array>();

  constructor(world: World) {
    this.#world = world;
  }

  /** True when the camera's bounds are present and valid (the side-scroller clamp may use them). Logs TAE2007 on change. */
  check(entity: EntityWith<"camera">): boolean {
    const camera = entity.camera;
    const bounds = camera.bounds;
    const boundsValid = bounds !== undefined && bounds.min.x <= bounds.max.x &&
      bounds.min.y <= bounds.max.y && bounds.min.z <= bounds.max.z;
    let values = this.#checked.get(entity.id);
    if (values === undefined) {
      this.#prune();
      values = new Float64Array(CHECKED_VALUES).fill(Number.NaN);
      this.#checked.set(entity.id, values);
    }
    if (this.#unchanged(values, entity)) return boundsValid;
    this.#remember(values, entity);
    if (bounds !== undefined && !boundsValid) {
      this.#log.warn(renderErrors.invalidCameraSettings({
        entity: entity.id,
        reason: `bounds.min (${vecText(bounds.min)}) exceeds bounds.max (${
          vecText(bounds.max)
        }) on some axis`,
      }));
    }
    const settings = camera.rigSettings;
    if (settings !== undefined && settings.minPitchDeg > settings.maxPitchDeg) {
      this.#log.warn(renderErrors.invalidCameraSettings({
        entity: entity.id,
        reason:
          `rigSettings.minPitchDeg (${settings.minPitchDeg}) exceeds rigSettings.maxPitchDeg (${settings.maxPitchDeg})`,
      }));
    }
    return boundsValid;
  }

  #unchanged(values: Float64Array, entity: EntityWith<"camera">): boolean {
    const { bounds, rigSettings } = entity.camera;
    if (values[0] !== (bounds === undefined ? 0 : 1)) return false;
    if (
      bounds !== undefined &&
      (values[1] !== bounds.min.x || values[2] !== bounds.min.y || values[3] !== bounds.min.z ||
        values[4] !== bounds.max.x || values[5] !== bounds.max.y || values[6] !== bounds.max.z)
    ) return false;
    if (values[7] !== (rigSettings === undefined ? 0 : 1)) return false;
    return rigSettings === undefined ||
      (values[8] === rigSettings.minPitchDeg && values[9] === rigSettings.maxPitchDeg);
  }

  #remember(values: Float64Array, entity: EntityWith<"camera">): void {
    const { bounds, rigSettings } = entity.camera;
    values.fill(0);
    if (bounds !== undefined) {
      values[0] = 1;
      values[1] = bounds.min.x;
      values[2] = bounds.min.y;
      values[3] = bounds.min.z;
      values[4] = bounds.max.x;
      values[5] = bounds.max.y;
      values[6] = bounds.max.z;
    }
    if (rigSettings !== undefined) {
      values[7] = 1;
      values[8] = rigSettings.minPitchDeg;
      values[9] = rigSettings.maxPitchDeg;
    }
  }

  /** Forget cameras that are no longer alive. */
  #prune(): void {
    for (const id of this.#checked.keys()) {
      if (this.#world.get(id) === undefined) this.#checked.delete(id);
    }
  }
}

function vecText(v: { readonly x: number; readonly y: number; readonly z: number }): string {
  return `${v.x}, ${v.y}, ${v.z}`;
}
