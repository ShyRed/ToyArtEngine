/**
 * Three-quarter camera rig: spring follow, dead zone, look-ahead (derived render state only).
 *
 * Every Perspective uses this rig in M01 (REN-03/REN-05 add the others). Per Frame:
 *
 * 1. The active camera is the active `camera` Entity with the lowest id (extras log TAE2003; none
 *    logs TAE2004 and the default pose aims at the origin).
 * 2. The followed point is the `follow` Entity's interpolated slot position when it is drawn,
 *    otherwise its live `transform.position`; a null or dead `follow` falls back to the camera
 *    Entity's own transform, then to the origin. The aim point adds `style.camera.targetHeight`.
 * 3. A ground-plane dead zone (camera-relative width × depth) keeps the focus still while the
 *    followed point moves inside it; a look-ahead offset (`lookAhead` meters in the move direction,
 *    smoothed over 0.4 s) leads the view.
 * 4. A spring (`style.camera.follow`) moves the aim toward focus + look-ahead with the real Frame
 *    delta (the simulated delta during `step()`, whose real delta is 0).
 * 5. `threeQuarterPose` turns the aim into the camera position.
 *
 * The rig snaps (no spring) whenever the active camera Entity changes, which includes every Level
 * load. Spring velocity, the look-ahead filter and the dead-zone center live here only; nothing is
 * written to Components (invariant 6).
 *
 * @module
 */

import {
  damp,
  degToRad,
  type EntityId,
  type EntityWith,
  getLogger,
  type Query,
  springStep,
  toOriginRelative,
  type Vec3,
  vec3,
  type World,
} from "@toyart/core";
import type { StylePreset } from "@toyart/style";
import "../components.ts";
import { threeQuarterPose } from "../camera/three_quarter_pose.ts";
import { renderErrors } from "../render_errors.ts";
import { placeObject, type RenderSync } from "./render_sync.ts";
import type { PerspectiveCamera, ThreeModule } from "./three_types.ts";

/** Seconds over which the look-ahead offset settles (diorama.md: smoothed over 0.4 s). */
const LOOK_AHEAD_SECONDS = 0.4;
/** Slower than this (m/s), the followed point counts as standing still. */
const LOOK_AHEAD_MIN_SPEED = 0.5;
/** Largest spring sub-step, for stability at low frame rates. */
const MAX_SPRING_STEP = 1 / 120;
/** Longer Frames (a hidden tab) are clamped. */
const MAX_FRAME_DELTA = 0.25;

/** Inputs of one `render.camera` run. */
export interface CameraFrame {
  readonly style: Readonly<StylePreset>;
  readonly realDelta: number;
  readonly delta: number;
  readonly frame: number;
  readonly origin: Readonly<Vec3>;
}

type SpringAxis = { value: number; velocity: number };

/** The camera and its follow state. */
export class CameraRig {
  readonly camera: PerspectiveCamera;
  /** The look-at point after dead zone, look-ahead and spring (float64 World Position). */
  readonly aim: Vec3 = vec3.create();
  /** The camera position (float64 World Position). */
  readonly position: Vec3 = vec3.create();
  /** Total camera yaw in degrees (style + Component). */
  yawDeg = 0;
  /** The current zoom (Component value; 1 without a camera). */
  zoom = 1;

  readonly #world: World;
  readonly #sync: RenderSync;
  readonly #cameras: Query<"camera">;
  readonly #log = getLogger("render");
  readonly #springs: [SpringAxis, SpringAxis, SpringAxis] = [
    { value: 0, velocity: 0 },
    { value: 0, velocity: 0 },
    { value: 0, velocity: 0 },
  ];
  readonly #focus: Vec3 = vec3.create();
  readonly #lookAhead: Vec3 = vec3.create();
  readonly #previousFollow: Vec3 = vec3.create();
  readonly #follow: Vec3 = vec3.create();
  readonly #pose = { position: vec3.create(), target: vec3.create() };
  readonly #relative: Vec3 = vec3.create();
  #activeId: EntityId | null | undefined = undefined;
  /** The (used camera, active count) last reported with TAE2003; 0 count = nothing reported. */
  #warnedUsed = -1;
  #warnedCount = 0;
  #warnedNone = false;

  constructor(three: ThreeModule, world: World, sync: RenderSync) {
    this.#world = world;
    this.#sync = sync;
    this.#cameras = world.query({ with: ["camera"] });
    this.camera = new three.PerspectiveCamera(22, 16 / 9, 1, 120);
    this.camera.name = "toyart:camera";
  }

  /** Field of view and clip planes from `style.camera`. */
  applyStyle(style: Readonly<StylePreset>): void {
    this.camera.fov = style.camera.fovDeg;
    this.camera.near = style.camera.near;
    this.camera.far = style.camera.far;
    this.camera.updateProjectionMatrix();
  }

  /** `render.camera`: aims the camera for this Frame. */
  update(frame: CameraFrame): void {
    const cameraStyle = frame.style.camera;
    const active = this.#selectActiveCamera(frame.frame);
    const activeId = active === undefined ? null : active.id;
    this.zoom = active?.camera.zoom ?? 1;
    this.yawDeg = cameraStyle.yawDeg + (active?.camera.yawDeg ?? 0);

    this.#followedPoint(this.#follow, active);
    this.#follow.y += cameraStyle.targetHeight;

    if (activeId !== this.#activeId) {
      this.#activeId = activeId;
      this.#snap(this.#follow);
    } else {
      const rawDelta = frame.realDelta > 0 ? frame.realDelta : frame.delta;
      const dt = Math.min(Math.max(rawDelta, 0), MAX_FRAME_DELTA);
      if (dt > 0) this.#advance(frame.style, dt);
    }

    this.aim.x = this.#springs[0].value;
    this.aim.y = this.#springs[1].value;
    this.aim.z = this.#springs[2].value;
    threeQuarterPose(
      this.#pose,
      this.aim,
      cameraStyle,
      this.zoom,
      this.yawDeg - cameraStyle.yawDeg,
    );
    vec3.copy(this.position, this.#pose.position);

    placeObject(this.camera, this.#pose.position, frame.origin);
    toOriginRelative(this.#relative, this.#pose.target, frame.origin);
    this.camera.lookAt(this.#relative.x, this.#relative.y, this.#relative.z);
    if (cameraStyle.rollDeg !== 0) this.camera.rotateZ(degToRad(cameraStyle.rollDeg));
  }

  #selectActiveCamera(frame: number): EntityWith<"camera"> | undefined {
    const cameras = this.#cameras.entities;
    let chosen: EntityWith<"camera"> | undefined;
    let activeCount = 0;
    for (let index = 0; index < cameras.length; index++) {
      const candidate = cameras[index];
      if (!candidate.camera.active) continue;
      activeCount++;
      if (chosen === undefined || candidate.id < chosen.id) chosen = candidate;
    }
    if (chosen === undefined) {
      if (!this.#warnedNone) {
        this.#warnedNone = true;
        this.#log.warn(renderErrors.noActiveCamera({ frame }));
      }
      this.#warnedCount = 0;
      return undefined;
    }
    this.#warnedNone = false;
    if (activeCount > 1) this.#warnMultiple(chosen.id, activeCount);
    else this.#warnedCount = 0;
    return chosen;
  }

  #warnMultiple(used: EntityId, count: number): void {
    // Only build the message when the situation changes, so a steady state costs nothing.
    if (used === this.#warnedUsed && count === this.#warnedCount) return;
    this.#warnedUsed = used;
    this.#warnedCount = count;
    const ids: number[] = [];
    for (const candidate of this.#cameras.entities) {
      if (candidate.camera.active) ids.push(candidate.id);
    }
    ids.sort((a, b) => a - b);
    this.#log.warn(renderErrors.multipleActiveCameras({ cameras: ids, used }));
  }

  /** Writes the point the camera follows (before targetHeight) into `out`. */
  #followedPoint(out: Vec3, active: EntityWith<"camera"> | undefined): void {
    if (active === undefined) {
      vec3.set(out, 0, 0, 0);
      return;
    }
    const followId = active.camera.follow;
    if (followId !== null) {
      const followed = this.#world.get(followId);
      if (followed !== undefined) {
        const slot = this.#sync.slotOf(followId);
        if (slot !== undefined) {
          vec3.copy(out, slot.worldPosition);
          return;
        }
        if (followed.transform !== undefined) {
          vec3.copy(out, followed.transform.position);
          return;
        }
      }
    }
    if (active.transform !== undefined) vec3.copy(out, active.transform.position);
    else vec3.set(out, 0, 0, 0);
  }

  #snap(target: Readonly<Vec3>): void {
    vec3.copy(this.#focus, target);
    vec3.copy(this.#previousFollow, target);
    vec3.set(this.#lookAhead, 0, 0, 0);
    this.#springs[0].value = target.x;
    this.#springs[1].value = target.y;
    this.#springs[2].value = target.z;
    for (const spring of this.#springs) spring.velocity = 0;
  }

  #advance(style: Readonly<StylePreset>, dt: number): void {
    const cameraStyle = style.camera;
    const follow = this.#follow;
    const yaw = degToRad(this.yawDeg);
    // Camera-relative ground axes (core yaw convention: at yaw 0 the camera looks toward -Z).
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const backX = Math.sin(yaw);
    const backZ = Math.cos(yaw);

    // Dead zone: move the focus only as far as needed to keep the followed point inside it.
    const dx = follow.x - this.#focus.x;
    const dz = follow.z - this.#focus.z;
    const alongRight = dx * rightX + dz * rightZ;
    const alongBack = dx * backX + dz * backZ;
    const pushRight = excess(alongRight, cameraStyle.deadZone.width / 2);
    const pushBack = excess(alongBack, cameraStyle.deadZone.depth / 2);
    this.#focus.x += rightX * pushRight + backX * pushBack;
    this.#focus.z += rightZ * pushRight + backZ * pushBack;
    this.#focus.y = follow.y;

    // Look-ahead: lead the view in the horizontal move direction, smoothed over 0.4 s.
    const velocityX = (follow.x - this.#previousFollow.x) / dt;
    const velocityZ = (follow.z - this.#previousFollow.z) / dt;
    vec3.copy(this.#previousFollow, follow);
    const speed = Math.hypot(velocityX, velocityZ);
    const lead = speed > LOOK_AHEAD_MIN_SPEED ? cameraStyle.lookAhead / speed : 0;
    const lambda = 3 / LOOK_AHEAD_SECONDS; // ~95 % settled after 0.4 s
    this.#lookAhead.x = damp(this.#lookAhead.x, velocityX * lead, lambda, dt);
    this.#lookAhead.z = damp(this.#lookAhead.z, velocityZ * lead, lambda, dt);

    // Spring toward focus + look-ahead, in sub-steps small enough to stay stable.
    const steps = Math.max(1, Math.ceil(dt / MAX_SPRING_STEP));
    const step = dt / steps;
    for (let index = 0; index < steps; index++) {
      springStep(this.#springs[0], this.#focus.x + this.#lookAhead.x, cameraStyle.follow, step);
      springStep(this.#springs[1], this.#focus.y, cameraStyle.follow, step);
      springStep(this.#springs[2], this.#focus.z + this.#lookAhead.z, cameraStyle.follow, step);
    }
  }
}

/** How far `value` lies outside [-half, half] (signed; 0 inside). */
function excess(value: number, half: number): number {
  if (value > half) return value - half;
  if (value < -half) return value + half;
  return 0;
}
