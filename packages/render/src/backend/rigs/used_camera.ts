/**
 * The used camera of a Frame (M02 contract §8.4 step 1): `selectActiveCamera` plus the warnings.
 * Several active cameras sharing the top priority log TAE2003 (once per situation); no active
 * camera logs TAE2004 (once until a camera is used again).
 *
 * @module
 */

import { type EntityWith, getLogger, type Query, type World } from "@toyart/core";
import "../../components.ts";
import { selectActiveCamera } from "../../camera/active_camera.ts";
import { renderErrors } from "../../render_errors.ts";

/** Picks the used camera every Frame and logs TAE2003 / TAE2004 when the situation changes. */
export class UsedCameraSelector {
  readonly #cameras: Query<"camera">;
  readonly #log = getLogger("render");
  /** The (used camera, tie count) last reported with TAE2003; 0 count = nothing reported. */
  #warnedUsed = -1;
  #warnedCount = 0;
  #warnedNone = false;

  constructor(world: World) {
    this.#cameras = world.query({ with: ["camera"] });
  }

  /** The used camera, or undefined (then the default pose is rendered). `frame` is time.frame for TAE2004. */
  select(frame: number): EntityWith<"camera"> | undefined {
    const cameras = this.#cameras.entities;
    const chosen = selectActiveCamera(cameras);
    if (chosen === undefined) {
      if (!this.#warnedNone) {
        this.#warnedNone = true;
        this.#log.warn(renderErrors.noActiveCamera({ frame }));
      }
      this.#warnedCount = 0;
      return undefined;
    }
    this.#warnedNone = false;
    let ties = 0;
    for (let index = 0; index < cameras.length; index++) {
      const candidate = cameras[index].camera;
      if (candidate.active && candidate.priority === chosen.camera.priority) ties++;
    }
    if (ties > 1) this.#warnTies(chosen, ties);
    else this.#warnedCount = 0;
    return chosen;
  }

  #warnTies(used: EntityWith<"camera">, count: number): void {
    // Only build the message when the situation changes, so a steady state costs nothing.
    if (used.id === this.#warnedUsed && count === this.#warnedCount) return;
    this.#warnedUsed = used.id;
    this.#warnedCount = count;
    const ids: number[] = [];
    for (const candidate of this.#cameras.entities) {
      if (candidate.camera.active && candidate.camera.priority === used.camera.priority) {
        ids.push(candidate.id);
      }
    }
    ids.sort((a, b) => a - b);
    this.#log.warn(renderErrors.multipleActiveCameras({ cameras: ids, used: used.id }));
  }
}
