/**
 * The camera dispatcher behind `render.camera` (M02 contract §8.4): picks the used camera and its
 * Camera Rig, blends between rigs and cameras, adds shake and zoom punch, and aims the three.js
 * camera. Derived render state only.
 *
 * Per Frame:
 *
 * 1. Used camera = `selectActiveCamera` (active, highest priority, then lowest id;
 *    `rigs/used_camera.ts`). Ties at the top priority log TAE2003; no active camera logs TAE2004
 *    and renders the default pose (three-quarter rig aimed at the origin). The used camera's settings are checked (TAE2007, `rigs/camera_settings_check.ts`).
 * 2. Rig = `resolveCameraRig` with the `perspective` Resource; the rig computes its pose from the
 *    followed point with the real Frame delta (or `time.delta` during `step()`). The followed point
 *    is the `follow` Entity's interpolated slot position when it is drawn, otherwise its live
 *    `transform.position`; a null or dead `follow` falls back to the camera's own transform, then
 *    to the origin.
 * 3. Blend: when the used camera changes and the previous one is still alive, or the used camera's
 *    rig changes, the view blends from the last displayed pose to the new rig's pose over the new
 *    camera's `blendSeconds` (`blendPose`, FOV eased alike). It snaps when the previous camera was
 *    despawned (Level load), when there was none, or when `blendSeconds` is 0.
 * 4. Shake and zoom punch: `traumaShake(trauma × shakeScale)` offsets position and look-at point
 *    in camera-local axes and adds roll (seed = camera id, t = `time.elapsed`); the FOV is
 *    multiplied by `zoomPunchFovScale(zoomPunch × shakeScale)`.
 * 5. `placeObject` + `lookAt` (M01 invariant 7), then the roll; FOV, near and far from the rig.
 *
 * Nothing is written to Components (invariant P9).
 *
 * @module
 */

import {
  clamp,
  degToRad,
  type EntityId,
  type EntityWith,
  type Perspective,
  toOriginRelative,
  type Vec3,
  vec3,
  type World,
} from "@toyart/core";
import type { StylePreset } from "@toyart/style";
import "../components.ts";
import { resolveCameraRig } from "../camera/active_camera.ts";
import { blendPose, easeInOutSine } from "../camera/blend.ts";
import type { CameraRigName } from "../camera/rig_defaults.ts";
import { traumaShake, zoomPunchFovScale } from "../camera/shake.ts";
import type { CameraPhysics } from "../render_plugin.ts";
import { placeObject } from "./render_sync.ts";
import { CameraSettingsCheck } from "./rigs/camera_settings_check.ts";
import { FollowRig } from "./rigs/follow_rig.ts";
import { FreeRig } from "./rigs/free_rig.ts";
import {
  type CameraRigBehaviour,
  copyRigPose,
  createRigPose,
  type RigFrame,
  type RigPose,
} from "./rigs/rig_types.ts";
import { SideScrollerRig } from "./rigs/side_scroller_rig.ts";
import { ThreeQuarterRig } from "./rigs/three_quarter_rig.ts";
import { UsedCameraSelector } from "./rigs/used_camera.ts";
import type { PerspectiveCamera, ThreeModule } from "./three_types.ts";

/** Longer Frames (a hidden tab) are clamped. */
const MAX_FRAME_DELTA = 0.25;

/** Inputs of one `render.camera` run. */
export interface CameraFrame {
  readonly style: Readonly<StylePreset>;
  readonly perspective: Perspective;
  readonly realDelta: number;
  readonly delta: number;
  /** `time.elapsed`: the shake noise time. */
  readonly elapsed: number;
  readonly frame: number;
  readonly origin: Readonly<Vec3>;
}

/** Where followed Entities are drawn (render sync's slots; structural, so tests can pass a stub). */
export interface DrawnPositions {
  slotOf(id: EntityId): { readonly worldPosition: Readonly<Vec3> } | undefined;
}

/** What the dispatcher reads besides the World. */
export interface CameraRigOptions {
  /** Physics reads for avoidance and side-scroller framing; absent when render is used alone. */
  readonly cameraPhysics?: CameraPhysics;
  /** The Renderer handle: `shakeScale` multiplies shake and zoom punch (read every Frame). */
  readonly shake: { readonly shakeScale: number };
}

/** The camera, the rigs and the blend state. */
export class CameraRig {
  readonly camera: PerspectiveCamera;
  /** The look-at point before shake (float64 World Position); the lights follow it. */
  readonly aim: Vec3 = vec3.create();
  /** The camera position before shake (float64 World Position). */
  readonly position: Vec3 = vec3.create();
  /** World yaw (deg) the camera looks along. */
  yawDeg = 0;
  /** The used camera's zoom (1 without a camera). */
  zoom = 1;
  /** Distance from the camera to the look-at point (m), FOV (deg, before zoom punch) and pitch (deg). */
  viewDistance = 0;
  viewFovDeg = 0;
  viewPitchDeg = 0;

  readonly #world: World;
  readonly #drawn: DrawnPositions;
  readonly #options: CameraRigOptions;
  readonly #usedCamera: UsedCameraSelector;
  readonly #settingsCheck: CameraSettingsCheck;
  readonly #rigs: Readonly<Record<CameraRigName, CameraRigBehaviour>> = {
    threeQuarter: new ThreeQuarterRig(),
    sideScroller: new SideScrollerRig(),
    follow: new FollowRig(true),
    orbit: new FollowRig(false),
    free: new FreeRig(),
  };
  readonly #rigFrame: RigFrame;
  readonly #rigPose = createRigPose();
  readonly #displayed = createRigPose();
  readonly #blendFrom = createRigPose();
  readonly #shake = { offset: vec3.create(), rollDeg: 0 };
  readonly #shaken: Vec3 = vec3.create();
  readonly #relative: Vec3 = vec3.create();
  /** undefined before the first Frame; null while no camera is used. */
  #usedId: EntityId | null | undefined = undefined;
  #usedRig: CameraRigName = "threeQuarter";
  #blending = false;
  #blendElapsed = 0;
  #blendSeconds = 0;
  #appliedFov = Number.NaN;
  #appliedNear = Number.NaN;
  #appliedFar = Number.NaN;

  constructor(three: ThreeModule, world: World, drawn: DrawnPositions, options: CameraRigOptions) {
    this.#world = world;
    this.#drawn = drawn;
    this.#options = options;
    this.#usedCamera = new UsedCameraSelector(world);
    this.#settingsCheck = new CameraSettingsCheck(world);
    this.camera = new three.PerspectiveCamera(22, 16 / 9, 1, 120);
    this.camera.name = "toyart:camera";
    this.#rigFrame = {
      camera: undefined,
      followed: vec3.create(),
      followedId: null,
      own: vec3.create(),
      style: world.resource("style").preset,
      dt: 0,
      snap: true,
      aspect: 16 / 9,
      physics: options.cameraPhysics,
      bounds: undefined,
    };
  }

  /** A style change: the projection is re-applied on the next update (FOV and clip planes come from the rig). */
  applyStyle(_style: Readonly<StylePreset>): void {
    this.#appliedFov = Number.NaN;
  }

  /** The rig that rendered the last Frame (tests and the debug overlay). */
  get rigName(): CameraRigName {
    return this.#usedRig;
  }

  /** The side-scroller rig (tests read its framing state). */
  get sideScroller(): SideScrollerRig {
    return this.#rigs.sideScroller as SideScrollerRig;
  }

  /** `render.camera`: aims the camera for this Frame. */
  update(frame: CameraFrame): void {
    const used = this.#usedCamera.select(frame.frame);
    const usedId = used === undefined ? null : used.id;
    const rigName = used === undefined
      ? "threeQuarter"
      : resolveCameraRig(used.camera, frame.perspective);
    const rawDelta = frame.realDelta > 0 ? frame.realDelta : frame.delta;
    const dt = clamp(rawDelta, 0, MAX_FRAME_DELTA) || 0;

    const rigFrame = this.#rigFrame;
    rigFrame.camera = used;
    rigFrame.style = frame.style;
    rigFrame.dt = dt;
    rigFrame.aspect = this.camera.aspect > 0 ? this.camera.aspect : 16 / 9;
    rigFrame.bounds = used !== undefined && this.#settingsCheck.check(used)
      ? used.camera.bounds
      : undefined;
    this.#followedPoint(used);

    if (usedId !== this.#usedId || rigName !== this.#usedRig) {
      this.#beginTransition(used);
      this.#usedId = usedId;
      this.#usedRig = rigName;
      rigFrame.snap = true;
    } else {
      rigFrame.snap = false;
      if (this.#blending) this.#blendElapsed += dt;
    }

    this.#rigs[rigName].update(rigFrame, this.#rigPose);
    this.#display(this.#rigPose);
    this.#apply(used, frame);
  }

  /** Starts a blend from the displayed pose when the previous camera is alive, else snaps. */
  #beginTransition(next: EntityWith<"camera"> | undefined): void {
    const previous = this.#usedId;
    const previousAlive = previous !== undefined && previous !== null &&
      this.#world.get(previous) !== undefined;
    const seconds = next?.camera.blendSeconds ?? 0;
    if (previousAlive && seconds > 0) {
      copyRigPose(this.#blendFrom, this.#displayed);
      this.#blending = true;
      this.#blendElapsed = 0;
      this.#blendSeconds = seconds;
    } else {
      this.#blending = false;
    }
  }

  /** The displayed (pre-shake) pose: the rig's pose, or the blend toward it. */
  #display(rigPose: Readonly<RigPose>): void {
    const displayed = this.#displayed;
    copyRigPose(displayed, rigPose);
    if (this.#blending) {
      const t = this.#blendElapsed / this.#blendSeconds;
      if (t >= 1) {
        this.#blending = false;
      } else {
        const from = this.#blendFrom;
        blendPose(displayed, from, rigPose, t);
        const eased = easeInOutSine(t);
        displayed.fovDeg = from.fovDeg + (rigPose.fovDeg - from.fovDeg) * eased;
        displayed.rollDeg = from.rollDeg + (rigPose.rollDeg - from.rollDeg) * eased;
      }
    }
    vec3.copy(this.position, displayed.position);
    vec3.copy(this.aim, displayed.target);
    this.yawDeg = displayed.yawDeg;
    this.viewDistance = displayed.distance;
    this.viewFovDeg = displayed.fovDeg;
    this.viewPitchDeg = displayed.pitchDeg;
  }

  /** Shake, zoom punch, projection and the three.js camera transform. */
  #apply(used: EntityWith<"camera"> | undefined, frame: CameraFrame): void {
    const displayed = this.#displayed;
    const scale = this.#options.shake.shakeScale;
    this.zoom = used?.camera.zoom ?? 1;
    const shake = this.#shake;
    traumaShake(shake, (used?.camera.trauma ?? 0) * scale, frame.elapsed, used?.id ?? 0);
    const fov = displayed.fovDeg * zoomPunchFovScale((used?.camera.zoomPunch ?? 0) * scale);
    this.#applyProjection(fov, displayed.near, displayed.far);

    // Camera-local shake axes: x right, y up, z back (core yaw convention).
    const yaw = degToRad(displayed.yawDeg);
    const offsetX = shake.offset.x * Math.cos(yaw) + shake.offset.z * Math.sin(yaw);
    const offsetY = shake.offset.y;
    const offsetZ = -shake.offset.x * Math.sin(yaw) + shake.offset.z * Math.cos(yaw);
    const shaken = this.#shaken;
    vec3.set(
      shaken,
      displayed.position.x + offsetX,
      displayed.position.y + offsetY,
      displayed.position.z + offsetZ,
    );
    placeObject(this.camera, shaken, frame.origin);
    vec3.set(
      shaken,
      displayed.target.x + offsetX,
      displayed.target.y + offsetY,
      displayed.target.z + offsetZ,
    );
    toOriginRelative(this.#relative, shaken, frame.origin);
    this.camera.lookAt(this.#relative.x, this.#relative.y, this.#relative.z);
    const roll = displayed.rollDeg + shake.rollDeg;
    if (roll !== 0) this.camera.rotateZ(degToRad(roll));
  }

  #applyProjection(fov: number, near: number, far: number): void {
    if (fov === this.#appliedFov && near === this.#appliedNear && far === this.#appliedFar) return;
    this.#appliedFov = fov;
    this.#appliedNear = near;
    this.#appliedFar = far;
    this.camera.fov = fov;
    this.camera.near = near;
    this.camera.far = far;
    this.camera.updateProjectionMatrix();
  }

  /** Fills the rig frame's followed point, followed Entity and the camera's own position. */
  #followedPoint(used: EntityWith<"camera"> | undefined): void {
    const frame = this.#rigFrame;
    frame.followedId = null;
    if (used === undefined) {
      vec3.set(frame.own, 0, 0, 0);
      vec3.set(frame.followed, 0, 0, 0);
      return;
    }
    if (used.transform !== undefined) vec3.copy(frame.own, used.transform.position);
    else vec3.set(frame.own, 0, 0, 0);
    const followId = used.camera.follow;
    if (followId !== null) {
      const followed = this.#world.get(followId);
      if (followed !== undefined) {
        const slot = this.#drawn.slotOf(followId);
        if (slot !== undefined) {
          frame.followedId = followId;
          vec3.copy(frame.followed, slot.worldPosition);
          return;
        }
        if (followed.transform !== undefined) {
          frame.followedId = followId;
          vec3.copy(frame.followed, followed.transform.position);
          return;
        }
      }
    }
    vec3.copy(frame.followed, frame.own);
  }
}
