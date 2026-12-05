/**
 * The runtime's copy of the Listener pose (M14 contract §7.2): the engine glue sets it once per
 * Frame; spatial voices read it. Copies values (never keeps the caller's objects), normalizes the
 * horizontal forward (−z when degenerate) and reports whether it moved more than the epsilon.
 *
 * @module
 */

import { SPATIAL_EPSILON_M } from "../audio_constants.ts";
import type { ListenerPose } from "../audio_types.ts";
import { distanceSquared, type MutableVec3 } from "./listener_space.ts";

/** Forward change (unit vectors, squared distance) that counts as a turn. */
const FORWARD_EPSILON_SQ = 1e-8;

/** The Listener pose the runtime uses this Frame. */
export class ListenerState implements ListenerPose {
  readonly position: MutableVec3 = { x: 0, y: 0, z: 0 };
  readonly forward: MutableVec3 = { x: 0, y: 0, z: -1 };
  /** Audio Feel `stereoWidth`. */
  stereoWidth = 1;
  /** True when the last `set` (or width change) moved the listener; spatial voices then update. */
  moved = true;
  readonly #lastPosition: MutableVec3 = { x: 0, y: 0, z: 0 };
  readonly #lastForward: MutableVec3 = { x: 0, y: 0, z: -1 };

  /** Copies a pose; `moved` is set when it differs by more than the spatial epsilon. */
  set(pose: ListenerPose): void {
    const position = pose.position;
    this.position.x = position.x;
    this.position.y = position.y;
    this.position.z = position.z;
    let fx = pose.forward.x;
    let fz = pose.forward.z;
    const length = Math.sqrt(fx * fx + fz * fz);
    if (!(length > 1e-9)) {
      fx = 0;
      fz = -1;
    } else {
      fx /= length;
      fz /= length;
    }
    this.forward.x = fx;
    this.forward.z = fz;
    if (
      distanceSquared(this.position, this.#lastPosition) > SPATIAL_EPSILON_M * SPATIAL_EPSILON_M ||
      distanceSquared(this.forward, this.#lastForward) > FORWARD_EPSILON_SQ
    ) {
      this.moved = true;
      this.#lastPosition.x = this.position.x;
      this.#lastPosition.y = this.position.y;
      this.#lastPosition.z = this.position.z;
      this.#lastForward.x = fx;
      this.#lastForward.z = fz;
    }
  }

  /** Sets the stereo width (0..1); a change marks the listener as moved. */
  setStereoWidth(width: number): void {
    const value = Number.isFinite(width) ? Math.min(1, Math.max(0, width)) : 1;
    if (value === this.stereoWidth) return;
    this.stereoWidth = value;
    this.moved = true;
  }
}
