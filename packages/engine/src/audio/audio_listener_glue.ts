/**
 * The Listener pose glue (AUD-04, M14 contract §7.2, §16.3): once per Frame, in `preRender` after
 * the camera System, the engine works out where the Player hears from and hands it to the audio
 * runtime. Rules, in order:
 *
 * 1. the first Entity with an active `audioListener` (and a `transform`): its World Position;
 * 2. else Audio Feel `listener = "target"`: the camera target (the Used Camera's `follow` Entity,
 *    else the camera's own Entity, which it aims at; the origin without a camera);
 * 3. `"cameraPlane"`: `(camera x, target y, 0)` with the camera's x from the renderer's view
 *    (the target's x until the first Frame was drawn).
 *
 * Forward is the camera's yaw on the horizontal plane (`usedCameraYawDeg`: core convention, 0 looks
 * toward −z), so a voice's listener-space yaw is also its direction relative to the view (the
 * Sound Cue Indicators use it). Allocation-free per Frame after the first one.
 *
 * @module
 */

import type { EntityWith, Query, Vec3, World } from "@toyart/core";
import type { ListenerPose } from "@toyart/audio";
import { selectUsedCamera, usedCameraYawDeg, type ViewOverride } from "@toyart/render";

/** Where the Audio Feel puts the listener when no Entity has an active `audioListener`. */
export type ListenerMode = "target" | "cameraPlane";

/** A writable 3-vector. */
interface MutableVec3 {
  x: number;
  y: number;
  z: number;
}

/** The facts the pose rules read (a reused scratch object; NaN marks an unknown number). */
export interface ListenerInputs {
  /** True when an Entity with an active `audioListener` was found. */
  hasListener: boolean;
  /** Its World Position. */
  readonly listener: MutableVec3;
  /** Audio Feel `listener`. */
  mode: ListenerMode;
  /** True when the camera has a target (its follow Entity or its own Entity). */
  hasTarget: boolean;
  /** The camera target's World Position. */
  readonly target: MutableVec3;
  /** The camera's World x (cameraPlane), NaN when unknown. */
  cameraX: number;
  /** The Used Camera's yaw, degrees (core convention: 0 looks toward −z, counterclockwise). */
  yawDeg: number;
}

/** A writable Listener pose. */
export interface MutableListenerPose extends ListenerPose {
  readonly position: MutableVec3;
  readonly forward: MutableVec3;
}

/**
 * A vector whose fields start as non-integer numbers, so V8 gives them a double representation
 * from the first write on (fields that start as small integers box every fractional store).
 */
class DoubleVec3 implements MutableVec3 {
  x = 0.5;
  y = 0.5;
  z = 0.5;
  constructor(x: number, y: number, z: number) {
    this.x = x;
    this.y = y;
    this.z = z;
  }
}

/** A fresh inputs object (no listener, no target, mode "target", yaw 0). */
export function createListenerInputs(): ListenerInputs {
  return {
    hasListener: false,
    listener: new DoubleVec3(0, 0, 0),
    mode: "target",
    hasTarget: false,
    target: new DoubleVec3(0, 0, 0),
    cameraX: NaN,
    yawDeg: 0,
  };
}

/** A fresh pose at the origin facing −z. */
export function createListenerPose(): MutableListenerPose {
  return { position: new DoubleVec3(0, 0, 0), forward: new DoubleVec3(0, 0, -1) };
}

const DEG_TO_RAD = Math.PI / 180;

/** Applies the §7.2 rules to `inputs`, writing `out` (returned). Pure and allocation-free. */
export function resolveListenerPose(
  inputs: Readonly<ListenerInputs>,
  out: MutableListenerPose,
): MutableListenerPose {
  const position = out.position;
  if (inputs.hasListener) {
    position.x = inputs.listener.x;
    position.y = inputs.listener.y;
    position.z = inputs.listener.z;
  } else {
    const target = inputs.target;
    const tx = inputs.hasTarget ? target.x : 0;
    const ty = inputs.hasTarget ? target.y : 0;
    const tz = inputs.hasTarget ? target.z : 0;
    if (inputs.mode === "cameraPlane") {
      position.x = Number.isNaN(inputs.cameraX) ? tx : inputs.cameraX;
      position.y = ty;
      position.z = 0;
    } else {
      position.x = tx;
      position.y = ty;
      position.z = tz;
    }
  }
  const yaw = inputs.yawDeg * DEG_TO_RAD;
  out.forward.x = -Math.sin(yaw);
  out.forward.y = 0;
  out.forward.z = -Math.cos(yaw);
  return out;
}

/** The renderer surface the glue reads: the view of the last drawn Frame. */
export interface ListenerView {
  currentView?(): ViewOverride | null;
}

/** Copies a position into a scratch vector. */
function copyInto(out: MutableVec3, from: Readonly<Vec3>): void {
  out.x = from.x;
  out.y = from.y;
  out.z = from.z;
}

/** Gathers the inputs from one World each Frame and computes the pose. */
export class ListenerGlue {
  readonly inputs: ListenerInputs = createListenerInputs();
  readonly pose: MutableListenerPose = createListenerPose();
  #world: World | null = null;
  #listeners: Query<"audioListener" | "transform"> | null = null;
  #cameras: Query<"camera"> | null = null;

  /** The pose of this Frame for `world` under the Audio Feel `mode`. */
  update(world: World, mode: ListenerMode, view: ListenerView | null): ListenerPose {
    if (this.#world !== world) this.#bind(world);
    const inputs = this.inputs;
    inputs.mode = mode;
    inputs.hasListener = this.#findListener();
    inputs.hasTarget = !inputs.hasListener && this.#findTarget(world);
    inputs.cameraX = NaN;
    if (!inputs.hasListener && mode === "cameraPlane") {
      const position = view?.currentView?.()?.position;
      if (position !== undefined) inputs.cameraX = position.x;
    }
    inputs.yawDeg = usedCameraYawDeg(world);
    return resolveListenerPose(inputs, this.pose);
  }

  #bind(world: World): void {
    this.#world = world;
    this.#listeners = world.query({ with: ["audioListener", "transform"] });
    this.#cameras = world.query({ with: ["camera"] });
  }

  #findListener(): boolean {
    const entities = this.#listeners!.entities;
    for (let i = 0; i < entities.length; i++) {
      const entity = entities[i];
      if (entity.audioListener.active) {
        copyInto(this.inputs.listener, entity.transform.position);
        return true;
      }
    }
    return false;
  }

  #findTarget(world: World): boolean {
    const used: EntityWith<"camera"> | undefined = selectUsedCamera(this.#cameras!.entities);
    if (used === undefined) return false;
    const follow = used.camera.follow;
    const followed = follow === null ? undefined : world.get(follow)?.transform;
    const transform = followed ?? used.transform;
    if (transform === undefined) return false;
    copyInto(this.inputs.target, transform.position);
    return true;
  }
}
