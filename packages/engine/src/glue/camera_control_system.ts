/**
 * System `engine.cameraControl` (tick; M02 contract §10.2, ADR 0032): the used camera with
 * `lookInput` turns the look Axis into `yawDeg`/`pitchDeg` and the zoom Axis into `zoom`; a used
 * `free` camera with `lookInput` flies its `transform` with `move`; every camera's `trauma` and
 * `zoomPunch` decay. Look and zoom come from slot 0's Input (the `input` Resource) only; while a
 * Group Camera applies (M20 §9.1) look input is ignored and zoom still works.
 *
 * Look scaling depends only on Tick-latched input (`input.tickDevice`, never the Frame-current
 * `input.device`, invariant P9), so camera-relative movement replays exactly: a recording made with
 * a gamepad replays headless with gamepad scaling.
 *
 * Pitch limits: follow, orbit and free clamp the total pitch (the rig's default pitch plus
 * `pitchDeg`) to `resolveFollowSettings`, exactly like their rigs; threeQuarter and sideScroller
 * clamp it to ±89°, like render's rigs.
 *
 * The three-quarter and side-scroller default pitches come from the Tick-evaluated Style Vector
 * (`camera.pitchDeg`, `camera.sideScroller.pitchDeg`; M03 §11.3), never from `style.preset`, which
 * materializes a new object whenever the style version changes (every Tick of a transition).
 *
 * Values are written only when they change, and nothing is allocated per Tick.
 *
 * @module
 */

import { clamp, defineSystem, degToRad, type EntityWith, type World } from "@toyart/core";
import {
  CAMERA_RIG_DEFAULTS,
  type CameraRigName,
  type FollowSettings,
  resolveCameraRig,
  resolveFollowSettings,
  selectUsedCamera,
} from "@toyart/render";
import { styleChannel } from "@toyart/style";

/** Look scaling for a gamepad stick: degrees per second at full deflection. */
export const GAMEPAD_LOOK_DEG_PER_SECOND = 180;
/** Look scaling for mouse, touch and no device: degrees per pixel of latched delta. */
export const POINTER_LOOK_DEG_PER_PIXEL = 0.15;
/** `zoom -= zoom Axis × ZOOM_PER_UNIT`. */
export const ZOOM_PER_UNIT = 0.1;
/** Zoom range the zoom Axis keeps the camera in. */
export const ZOOM_RANGE: { readonly min: 0.5; readonly max: 2 } = { min: 0.5, max: 2 };
/** Trauma decay per second: full trauma lasts at most about 300 ms (accessibility limit). */
export const TRAUMA_DECAY_PER_SECOND = 3.4;
/** Zoom punch decay per second (250 ms). */
export const ZOOM_PUNCH_DECAY_PER_SECOND = 4;
/** Pitch limit of the rigs without follow settings (threeQuarter, sideScroller). */
const PLAIN_RIG_PITCH_LIMIT_DEG = 89;
/** Style Vector offset of the three-quarter rig pitch (M03 §11.3; resolved once). */
const THREE_QUARTER_PITCH = styleChannel("camera.pitchDeg");
/** Style Vector offset of the side-scroller rig pitch (M03 §11.3; resolved once). */
const SIDE_SCROLLER_PITCH = styleChannel("camera.sideScroller.pitchDeg");

/** Reused by every run; the System runs synchronously, so one scratch object is enough. */
const settings: FollowSettings = {
  distance: 0,
  minPitchDeg: 0,
  maxPitchDeg: 0,
  stiffness: 0,
  damping: 0,
};

/** engine.cameraControl: look and zoom input into camera Component data; shake decay. */
export const cameraControlSystem = defineSystem({
  phase: "tick",
  queries: { cameras: { with: ["camera"] } },
  doc:
    "Turns look and zoom input into the used camera's yawDeg, pitchDeg and zoom, flies a free camera with move, and decays trauma and zoomPunch.",
  run(world, { queries, dt }) {
    const cameras = queries.cameras.entities;
    const used = selectUsedCamera(cameras);
    if (used !== undefined && used.camera.lookInput) applyLookInput(world, used, dt);
    for (let index = 0; index < cameras.length; index++) {
      const camera = cameras[index].camera;
      if (camera.trauma > 0) {
        camera.trauma = Math.max(0, camera.trauma - TRAUMA_DECAY_PER_SECOND * dt);
      }
      if (camera.zoomPunch > 0) {
        camera.zoomPunch = Math.max(0, camera.zoomPunch - ZOOM_PUNCH_DECAY_PER_SECOND * dt);
      }
    }
  },
});

/** Look, zoom and free flight for the used camera. */
function applyLookInput(world: World, used: EntityWith<"camera">, dt: number): void {
  const camera = used.camera;
  const input = world.resource("input");
  const rig = resolveCameraRig(camera, world.resource("perspective").current);

  // M20 §9.1: while a Group Camera applies, its framing keeps the authored yaw and pitch.
  const groupFramed = used.groupCamera !== undefined &&
    (rig === "threeQuarter" || rig === "sideScroller");
  const look = input.axis("look");
  if (!groupFramed && (look.x !== 0 || look.y !== 0)) {
    const scale = input.tickDevice === "gamepad"
      ? GAMEPAD_LOOK_DEG_PER_SECOND * dt
      : POINTER_LOOK_DEG_PER_PIXEL;
    if (look.x !== 0) camera.yawDeg -= look.x * scale;
    if (look.y !== 0) {
      const base = defaultPitchDeg(world, rig);
      let min = -PLAIN_RIG_PITCH_LIMIT_DEG;
      let max = PLAIN_RIG_PITCH_LIMIT_DEG;
      if (rig === "follow" || rig === "orbit" || rig === "free") {
        resolveFollowSettings(settings, camera, rig);
        min = settings.minPitchDeg;
        max = settings.maxPitchDeg;
      }
      camera.pitchDeg = clamp(base + camera.pitchDeg + look.y * scale, min, max) - base;
    }
  }

  const zoom = input.axis("zoom");
  if (zoom !== 0) {
    camera.zoom = clamp(camera.zoom - zoom * ZOOM_PER_UNIT, ZOOM_RANGE.min, ZOOM_RANGE.max);
  }

  if (rig === "free") flyFreeCamera(world, used, dt);
}

/** The rig's own pitch that `camera.pitchDeg` adds to (free: 0). */
function defaultPitchDeg(world: World, rig: CameraRigName): number {
  switch (rig) {
    case "threeQuarter":
      return world.resource("style").vector[THREE_QUARTER_PITCH];
    case "sideScroller":
      return world.resource("style").vector[SIDE_SCROLLER_PITCH];
    case "follow":
      return CAMERA_RIG_DEFAULTS.follow.pitchDeg;
    case "orbit":
      return CAMERA_RIG_DEFAULTS.orbit.pitchDeg;
    case "free":
      return 0;
  }
}

/**
 * `move` flies a free camera's `transform` at `moveSpeed` (8 m/s) along its view: move.y forward
 * (pitch included, positive pitch looks down), move.x to the right. Same yaw convention as the free
 * rig: yaw 0 looks toward -Z.
 */
function flyFreeCamera(world: World, used: EntityWith<"camera">, dt: number): void {
  const transform = world.get(used.id)?.transform;
  if (transform === undefined) return;
  const move = world.resource("input").axis("move");
  if (move.x === 0 && move.y === 0) return;
  resolveFollowSettings(settings, used.camera, "free");
  const yaw = degToRad(used.camera.yawDeg);
  const pitch = degToRad(clamp(used.camera.pitchDeg, settings.minPitchDeg, settings.maxPitchDeg));
  const step = CAMERA_RIG_DEFAULTS.free.moveSpeed * dt;
  const forward = move.y * step;
  const right = move.x * step;
  const cosPitch = Math.cos(pitch);
  const position = transform.position;
  position.x += -Math.sin(yaw) * cosPitch * forward + Math.cos(yaw) * right;
  position.y += -Math.sin(pitch) * forward;
  position.z += -Math.cos(yaw) * cosPitch * forward - Math.sin(yaw) * right;
}
