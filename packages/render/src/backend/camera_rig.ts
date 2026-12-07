/**
 * The camera dispatcher behind `render.camera` (M02 contract §8.4): picks the used camera and its
 * Camera Rig, blends between rigs and cameras, adds shake and zoom punch, and aims the three.js
 * camera. Derived render state only.
 *
 * Per Frame:
 *
 * 1. Used camera = `selectUsedCamera` (active, highest priority, then lowest id;
 *    `rigs/used_camera.ts`). Ties at the top priority log TAE2003; no active camera logs TAE2004
 *    and renders the default pose (three-quarter rig aimed at the origin). The used camera's settings are checked (TAE2007, `rigs/camera_settings_check.ts`).
 * 2. Rig = `resolveCameraRig` with the `perspective` Resource; the rig computes its pose from the
 *    followed point with the real Frame delta (or `time.delta` during `step()`). The followed point
 *    is the `follow` Entity's interpolated slot position when it is drawn, otherwise its live
 *    `transform.position`; a null or dead `follow` falls back to the camera's own transform, then
 *    to the origin. When the used camera has `groupCamera` and the rig is threeQuarter or
 *    sideScroller, the followed point and the rig distance are the smoothed group framing
 *    instead (M20 §8.4, `rigs/group_follow.ts`).
 * 3. Blend: when the used camera changes and the previous one is still alive, or the used camera's
 *    rig changes, the view blends from the last displayed pose to the new rig's pose over the new
 *    camera's `blendSeconds` (`blendPose`, FOV eased alike). It snaps when the previous camera was
 *    despawned (Level load), when there was none, or when `blendSeconds` is 0.
 * 4. Shake and zoom punch: `traumaShake(trauma × shakeScale)` (renderer.shakeScale × the style's
 *    `camera.shakeScale`, M03 §11.7) offsets position and look-at point
 *    in camera-local axes and adds roll (seed = camera id, t = `time.elapsed`); the FOV is
 *    multiplied by `zoomPunchFovScale(zoomPunch × shakeScale)`.
 * 5. `placeObject` + `lookAt` (M01 invariant 7), then the roll; FOV, near and far from the rig.
 *
 * Camera numbers come from the Frame's interpolated Style Vector (`CameraFrame.cameraStyle`, M03
 * §11.2). For a deterministic capture (§11.6) `saveState` keeps the dispatcher's and every rig's
 * state, `update(frame, true)` snaps every spring, look-ahead, dead zone and blend to its target,
 * and `restoreState` puts the state back so the next regular Frame is undisturbed.
 *
 * Nothing is written to Components (invariant P9).
 *
 * @module
 */

import {
  clamp,
  type EntityId,
  type EntityWith,
  type Perspective,
  type Vec3,
  vec3,
  type World,
} from "@toyart/core";
import "../components.ts";
import type { CameraStyleValues } from "../camera/camera_params.ts";
import { resolveCameraRig } from "../camera/active_camera.ts";
import { blendPose, easeInOutSine } from "../camera/blend.ts";
import { createCameraStyleValues } from "../camera/camera_params.ts";
import type { CameraRigName } from "../camera/rig_defaults.ts";
import type { CameraPhysics } from "../render_plugin.ts";
import { CameraPlacement } from "./rigs/camera_placement.ts";
import { CameraSettingsCheck } from "./rigs/camera_settings_check.ts";
import { type DrawnPositions, fillFollowedPoint } from "./rigs/followed_point.ts";
import { FollowRig } from "./rigs/follow_rig.ts";
import { FreeRig } from "./rigs/free_rig.ts";
import { GroupFollow } from "./rigs/group_follow.ts";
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
import type { RenderAccessibility } from "../accessibility.ts";
import { CAMERA_LAG_SCALE_MAX, CAMERA_LAG_SCALE_MIN } from "./rigs/camera_lag.ts";
import type { PerspectiveCamera, ThreeModule } from "./three_types.ts";

/** Longer Frames (a hidden tab) are clamped. */
const MAX_FRAME_DELTA = 0.25;

/** Inputs of one `render.camera` run. */
export interface CameraFrame {
  /** This Frame's camera numbers (the interpolated Style Vector's `camera` channels). */
  readonly cameraStyle: Readonly<CameraStyleValues>;
  readonly perspective: Perspective;
  readonly realDelta: number;
  readonly delta: number;
  /** `time.elapsed`: the shake noise time. */
  readonly elapsed: number;
  readonly frame: number;
  readonly origin: Readonly<Vec3>;
}

export type { DrawnPositions } from "./rigs/followed_point.ts";

/** What the dispatcher reads besides the World. */
export interface CameraRigOptions {
  /** Physics reads for avoidance and side-scroller framing; absent when render is used alone. */
  readonly cameraPhysics?: CameraPhysics;
  /**
   * The Renderer handle: `shakeScale` multiplies shake and zoom punch; since M18 (§13.1)
   * `accessibility.cameraLagScale` scales the follow lag (both read every Frame).
   */
  readonly shake: RendererCameraKnobs;
}

/**
 * The Renderer members the camera (and, since M18, the post uniforms) read every Frame: the
 * browser render Plugin passes its `RendererFacade`.
 */
export interface RendererCameraKnobs {
  readonly shakeScale: number;
  /** Since M18 (§13.1): camera lag, DoF blur and bloom scales; absent: all 1. */
  readonly accessibility?: Readonly<
    Pick<RenderAccessibility, "cameraLagScale" | "tiltShiftScale" | "bloomScale">
  >;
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
  readonly #groupFollow: GroupFollow;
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
  readonly #placement = new CameraPlacement();
  readonly #savedDisplayed = createRigPose();
  readonly #savedBlendFrom = createRigPose();
  #saved = {
    usedId: undefined as EntityId | null | undefined,
    usedRig: "threeQuarter" as CameraRigName,
    blending: false,
    blendElapsed: 0,
    blendSeconds: 0,
  };
  /** undefined before the first Frame; null while no camera is used. */
  #usedId: EntityId | null | undefined = undefined;
  #usedRig: CameraRigName = "threeQuarter";
  #blending = false;
  #blendElapsed = 0;
  #blendSeconds = 0;

  constructor(three: ThreeModule, world: World, drawn: DrawnPositions, options: CameraRigOptions) {
    this.#world = world;
    this.#drawn = drawn;
    this.#options = options;
    this.#usedCamera = new UsedCameraSelector(world);
    this.#settingsCheck = new CameraSettingsCheck(world);
    this.#groupFollow = new GroupFollow(world);
    this.camera = new three.PerspectiveCamera(22, 16 / 9, 1, 120);
    this.camera.name = "toyart:camera";
    this.#rigFrame = {
      camera: undefined,
      followed: vec3.create(),
      followedId: null,
      own: vec3.create(),
      cameraStyle: createCameraStyleValues(),
      dt: 0,
      snap: true,
      aspect: 16 / 9,
      physics: options.cameraPhysics,
      bounds: undefined,
      groupDistance: 0,
      lagScale: 1,
    };
  }

  /** Forces the projection to be re-applied on the next update (after a capture changed it). */
  invalidateProjection(): void {
    this.#placement.invalidateProjection();
  }

  /** Keeps the dispatcher's and every rig's state (deterministic capture, §11.6). */
  saveState(): void {
    for (const rig of Object.values(this.#rigs)) rig.save();
    this.#groupFollow.save();
    copyRigPose(this.#savedDisplayed, this.#displayed);
    copyRigPose(this.#savedBlendFrom, this.#blendFrom);
    const saved = this.#saved;
    saved.usedId = this.#usedId;
    saved.usedRig = this.#usedRig;
    saved.blending = this.#blending;
    saved.blendElapsed = this.#blendElapsed;
    saved.blendSeconds = this.#blendSeconds;
  }

  /** Restores what {@link saveState} kept. */
  restoreState(): void {
    for (const rig of Object.values(this.#rigs)) rig.restore();
    this.#groupFollow.restore();
    copyRigPose(this.#displayed, this.#savedDisplayed);
    copyRigPose(this.#blendFrom, this.#savedBlendFrom);
    const saved = this.#saved;
    this.#usedId = saved.usedId;
    this.#usedRig = saved.usedRig;
    this.#blending = saved.blending;
    this.#blendElapsed = saved.blendElapsed;
    this.#blendSeconds = saved.blendSeconds;
    this.#placement.invalidateProjection();
  }

  /** The rig that rendered the last Frame (tests and the debug overlay). */
  get rigName(): CameraRigName {
    return this.#usedRig;
  }

  /** The side-scroller rig (tests read its framing state). */
  get sideScroller(): SideScrollerRig {
    return this.#rigs.sideScroller as SideScrollerRig;
  }

  /** The Group Camera's smoothed state (tests and the debug overlay read it). */
  get groupFollow(): GroupFollow {
    return this.#groupFollow;
  }

  /**
   * `render.camera`: aims the camera for this Frame. `snap` (deterministic captures) snaps every
   * spring, look-ahead, dead zone and blend to its target.
   */
  update(frame: CameraFrame, snap = false): void {
    const used = this.#usedCamera.select(frame.frame);
    const usedId = used === undefined ? null : used.id;
    const rigName = used === undefined
      ? "threeQuarter"
      : resolveCameraRig(used.camera, frame.perspective);
    const rawDelta = frame.realDelta > 0 ? frame.realDelta : frame.delta;
    const dt = clamp(rawDelta, 0, MAX_FRAME_DELTA) || 0;

    const rigFrame = this.#rigFrame;
    rigFrame.camera = used;
    rigFrame.cameraStyle = frame.cameraStyle;
    rigFrame.dt = dt;
    // M18 §13.1, clamped inline (no fractional call argument, PERF-05).
    const lag = this.#options.shake.accessibility?.cameraLagScale ?? CAMERA_LAG_SCALE_MAX;
    rigFrame.lagScale = !(lag === lag) || lag > CAMERA_LAG_SCALE_MAX
      ? CAMERA_LAG_SCALE_MAX
      : lag < CAMERA_LAG_SCALE_MIN
      ? CAMERA_LAG_SCALE_MIN
      : lag;
    rigFrame.aspect = this.camera.aspect > 0 ? this.camera.aspect : 16 / 9;
    rigFrame.bounds = used !== undefined && this.#settingsCheck.check(used)
      ? used.camera.bounds
      : undefined;
    fillFollowedPoint(rigFrame, used, this.#world, this.#drawn);

    if (usedId !== this.#usedId || rigName !== this.#usedRig) {
      this.#beginTransition(used);
      this.#usedId = usedId;
      this.#usedRig = rigName;
      rigFrame.snap = true;
    } else {
      rigFrame.snap = false;
      if (this.#blending) this.#blendElapsed += dt;
    }
    if (snap) {
      rigFrame.snap = true;
      this.#blending = false;
    }

    this.#groupFollow.apply(rigFrame, rigName, this.#drawn);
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

  /** Shake, zoom punch, projection and the three.js camera transform (rigs/camera_placement.ts). */
  #apply(used: EntityWith<"camera"> | undefined, frame: CameraFrame): void {
    this.zoom = used?.camera.zoom ?? 1;
    this.#placement.apply(
      this.camera,
      this.#displayed,
      used,
      this.#options.shake.shakeScale * frame.cameraStyle.shakeScale,
      frame.elapsed,
      frame.origin,
    );
  }
}
