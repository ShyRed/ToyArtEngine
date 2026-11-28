/**
 * Side-scroller Camera Rig (REN-05; M02 contract §8.3): `stepSideScrollerFraming` decides the view
 * center, a soft X spring (120/20/1) smooths it, and the camera sits 30 m × zoom back along a 4°
 * pitch (+ `camera.pitchDeg`) on the followed point's lane, looking along -Z with a 20° FOV.
 *
 * Ground state comes from `CameraPhysics.grounded/groundY` of the followed Entity; without the seam,
 * or for an Entity that is not a character, the target counts as grounded with
 * `groundY = target.y`. The followed velocity is measured from Frame to Frame.
 *
 * @module
 */

import { degToRad, springStep, type Vec3, vec3 } from "@toyart/core";
import { followPose } from "../../camera/follow_pose.ts";
import { CAMERA_RIG_DEFAULTS } from "../../camera/rig_defaults.ts";
import {
  createSideScrollerFraming,
  type SideScrollerFraming,
  stepSideScrollerFraming,
} from "../../camera/side_scroller_framing.ts";
import {
  type CameraRigBehaviour,
  limitPitch,
  MAX_SPRING_STEP,
  type RigFrame,
  type RigPose,
} from "./rig_types.ts";

const RIG = CAMERA_RIG_DEFAULTS.sideScroller;

/** The input object the rig refills every Frame. */
interface FramingInput {
  readonly target: Vec3;
  velocityX: number;
  velocityY: number;
  grounded: boolean;
  groundY: number;
  bounds: { readonly min: Readonly<Vec3>; readonly max: Readonly<Vec3> } | undefined;
  viewHalfWidth: number;
  viewHalfHeight: number;
}

/** The side-scroller rig and its framing state. */
export class SideScrollerRig implements CameraRigBehaviour {
  /** The framing state (exposed for tests and the debug overlay; never written from outside). */
  readonly framing: SideScrollerFraming = createSideScrollerFraming();
  readonly #input: FramingInput = {
    target: vec3.create(),
    velocityX: 0,
    velocityY: 0,
    grounded: true,
    groundY: 0,
    bounds: undefined,
    viewHalfWidth: 0,
    viewHalfHeight: 0,
  };
  readonly #previous: Vec3 = vec3.create();
  readonly #springX = { value: 0, velocity: 0 };
  readonly #aim: Vec3 = vec3.create();

  update(frame: Readonly<RigFrame>, out: RigPose): void {
    const camera = frame.camera?.camera;
    const distance = RIG.distance * (camera?.zoom ?? 1);
    const input = this.#input;
    this.#readTarget(frame);
    input.bounds = frame.bounds;
    input.viewHalfHeight = distance * Math.tan(degToRad(RIG.fovDeg) / 2);
    input.viewHalfWidth = input.viewHalfHeight * frame.aspect;

    const framing = this.framing;
    if (frame.snap) {
      framing.initialized = false;
      stepSideScrollerFraming(framing, input, 0);
      this.#springX.value = viewCenterX(framing);
      this.#springX.velocity = 0;
    } else if (frame.dt > 0) {
      stepSideScrollerFraming(framing, input, frame.dt);
      const goal = viewCenterX(framing);
      const steps = Math.max(1, Math.ceil(frame.dt / MAX_SPRING_STEP));
      const step = frame.dt / steps;
      for (let index = 0; index < steps; index++) {
        springStep(this.#springX, goal, RIG.follow, step);
      }
    }

    this.#aim.x = this.#springX.value;
    this.#aim.y = framing.focusY + RIG.verticalOffset + framing.fallOffset + framing.boundsOffsetY;
    this.#aim.z = input.target.z; // the lane
    const pitchDeg = limitPitch(RIG.pitchDeg + (camera?.pitchDeg ?? 0));
    followPose(out, this.#aim, 0, pitchDeg, distance);
    out.fovDeg = RIG.fovDeg;
    out.near = RIG.near;
    out.far = RIG.far;
    out.rollDeg = 0;
    out.yawDeg = 0;
    out.pitchDeg = pitchDeg;
    out.distance = distance;
  }

  /** Target, Frame-to-Frame velocity and ground state of the followed point. */
  #readTarget(frame: Readonly<RigFrame>): void {
    const input = this.#input;
    const target = input.target;
    vec3.copy(target, frame.followed);
    if (frame.snap) {
      input.velocityX = 0;
      input.velocityY = 0;
    } else if (frame.dt > 0) {
      input.velocityX = (target.x - this.#previous.x) / frame.dt;
      input.velocityY = (target.y - this.#previous.y) / frame.dt;
    }
    vec3.copy(this.#previous, target);

    input.grounded = true;
    input.groundY = target.y;
    const physics = frame.physics;
    const followed = frame.followedId;
    if (physics === undefined || followed === null) return;
    const grounded = physics.grounded(followed);
    if (grounded === undefined) return; // not a character
    input.grounded = grounded;
    input.groundY = physics.groundY(followed) ?? target.y;
  }
}

/** The view center on X the spring follows. */
function viewCenterX(framing: Readonly<SideScrollerFraming>): number {
  return framing.focusX + framing.lookAheadX + framing.boundsOffsetX;
}
