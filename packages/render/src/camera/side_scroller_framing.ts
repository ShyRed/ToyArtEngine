/**
 * Side-scroller framing (REN-05; M02 contract §8.3): dead zone, look-ahead with a reversal delay,
 * vertical framing that targets the ground height and moves only after landing while the
 * character stays inside the airborne window (ADR 0032), fall look-down and soft bounds.
 *
 * Numbers come from the Style Vector's `camera.sideScroller.*` channels (M03 §11.3; the rig passes
 * them as `settings`), defaulting to `CAMERA_RIG_DEFAULTS.sideScroller`, which equals both shipped
 * presets' values. The view center the backend aims at is
 * `(focusX + lookAheadX + boundsOffsetX, focusY + verticalOffset + fallOffset + boundsOffsetY)`
 * on the target's lane; the backend adds a soft X spring on top.
 *
 * @module
 */

import { damp, type Vec3 } from "@toyart/core";
import { CAMERA_RIG_DEFAULTS } from "./rig_defaults.ts";

/** Framing state of one side-scroller camera (derived render state, never Component data). */
export interface SideScrollerFraming {
  focusX: number;
  focusY: number;
  standOffset: number;
  lookAheadX: number;
  lookDirection: -1 | 0 | 1;
  reverseSeconds: number;
  airborneSeconds: number;
  fallOffset: number;
  initialized: boolean;
  /** Offset the soft bounds clamp adds to the view center on X (0 inside the bounds). */
  boundsOffsetX: number;
  /** Offset the soft bounds clamp adds to the view center on Y (0 inside the bounds). */
  boundsOffsetY: number;
}

/** What the framing reads each Frame. */
export interface SideScrollerInput {
  /** Followed point (capsule center for characters). */
  readonly target: Readonly<Vec3>;
  readonly velocityX: number;
  readonly velocityY: number;
  /** From CameraPhysics.grounded; non-characters count as grounded. */
  readonly grounded: boolean;
  /** From CameraPhysics.groundY (feet height at the last grounded Tick); non-characters pass target.y. */
  readonly groundY: number;
  readonly bounds?: { readonly min: Readonly<Vec3>; readonly max: Readonly<Vec3> };
  /** Half extents of the view at the rig distance (from the canvas aspect); used by the bounds clamp. */
  readonly viewHalfWidth: number;
  readonly viewHalfHeight: number;
}

/** The framing numbers (the `camera.sideScroller` style section without the projection fields). */
export interface SideScrollerSettings {
  readonly verticalOffset: number;
  readonly deadZoneHalfWidth: number;
  readonly lookAhead: number;
  readonly lookAheadBlendSeconds: number;
  readonly lookAheadReverseDelaySeconds: number;
  readonly groundFollowRate: number;
  readonly airWindowHeight: number;
  readonly airWindowBelow: number;
  readonly fallLookDownAfterSeconds: number;
  readonly fallLookDown: number;
  readonly fallLookDownSeconds: number;
  readonly boundsSoftStopSeconds: number;
}

/** Below this speed (m/s) the look direction does not change. */
const LOOK_MIN_SPEED = 0.5;
/** Shortest blend times (s), so a blend through 0 keeps the rates finite. */
const MIN_SECONDS = 1e-3;
/** Tolerance for summed Frame deltas (60 × 1/60 s may land just above or below 1 s). */
const TIME_EPSILON = 1e-9;
/** A grounded focus this close to the ground height (m) snaps onto it, so it rests bit-exactly. */
const FOCUS_SNAP = 1e-4;

/** A fresh, uninitialized framing state (the first step initializes it from the input). */
export function createSideScrollerFraming(): SideScrollerFraming {
  return {
    focusX: 0,
    focusY: 0,
    standOffset: 0,
    lookAheadX: 0,
    lookDirection: 0,
    reverseSeconds: 0,
    airborneSeconds: 0,
    fallOffset: 0,
    initialized: false,
    boundsOffsetX: 0,
    boundsOffsetY: 0,
  };
}

/**
 * Advances the framing by dt (seconds). No allocation.
 *
 * The first call only initializes the state from the input (focus on the target and its ground,
 * bounds clamp applied at once); later calls with `dt <= 0` change nothing.
 */
export function stepSideScrollerFraming(
  state: SideScrollerFraming,
  input: SideScrollerInput,
  dt: number,
  settings: SideScrollerSettings = CAMERA_RIG_DEFAULTS.sideScroller,
): void {
  const target = input.target;
  if (!state.initialized) {
    state.focusX = target.x;
    state.focusY = input.groundY;
    state.standOffset = target.y - input.groundY;
    state.lookAheadX = 0;
    state.lookDirection = 0;
    state.reverseSeconds = 0;
    state.airborneSeconds = 0;
    state.fallOffset = 0;
    state.initialized = true;
    state.boundsOffsetX = boundsGoalX(state, input);
    state.boundsOffsetY = boundsGoalY(state, input, settings);
    return;
  }
  if (!(dt > 0)) return;

  stepHorizontal(state, input, dt, settings);
  stepVertical(state, input, dt, settings);

  // Bounds clamp approach rate: about 95 % settled after boundsSoftStopSeconds.
  const boundsRate = 3 / Math.max(settings.boundsSoftStopSeconds, MIN_SECONDS);
  state.boundsOffsetX = damp(state.boundsOffsetX, boundsGoalX(state, input), boundsRate, dt);
  state.boundsOffsetY = damp(
    state.boundsOffsetY,
    boundsGoalY(state, input, settings),
    boundsRate,
    dt,
  );
}

/** Dead zone, look direction with the reversal delay, and the look-ahead ease. */
function stepHorizontal(
  state: SideScrollerFraming,
  input: SideScrollerInput,
  dt: number,
  settings: SideScrollerSettings,
): void {
  const x = input.target.x;
  const halfWidth = settings.deadZoneHalfWidth;
  if (x > state.focusX + halfWidth) state.focusX = x - halfWidth;
  else if (x < state.focusX - halfWidth) state.focusX = x + halfWidth;

  const velocity = input.velocityX;
  const moving = velocity > LOOK_MIN_SPEED ? 1 : velocity < -LOOK_MIN_SPEED ? -1 : 0;
  if (moving === 0 || moving === state.lookDirection) {
    state.reverseSeconds = 0; // a reversal needs continuous opposite movement
  } else if (state.lookDirection === 0) {
    state.lookDirection = moving;
  } else {
    state.reverseSeconds += dt;
    if (state.reverseSeconds >= settings.lookAheadReverseDelaySeconds - TIME_EPSILON) {
      state.lookDirection = moving;
      state.reverseSeconds = 0;
    }
  }
  // Look-ahead approach rate: about 95 % settled after lookAheadBlendSeconds.
  state.lookAheadX = damp(
    state.lookAheadX,
    state.lookDirection * settings.lookAhead,
    3 / Math.max(settings.lookAheadBlendSeconds, MIN_SECONDS),
    dt,
  );
}

/** Ground-height framing, the airborne window and the fall look-down. */
function stepVertical(
  state: SideScrollerFraming,
  input: SideScrollerInput,
  dt: number,
  settings: SideScrollerSettings,
): void {
  if (input.grounded) {
    state.airborneSeconds = 0;
    state.standOffset = input.target.y - input.groundY;
    const focusY = damp(state.focusY, input.groundY, settings.groundFollowRate, dt);
    state.focusY = Math.abs(focusY - input.groundY) < FOCUS_SNAP ? input.groundY : focusY;
  } else {
    state.airborneSeconds += dt;
    const feet = input.target.y - state.standOffset;
    const bottom = state.focusY - settings.airWindowBelow;
    const top = state.focusY + settings.airWindowHeight;
    // Inside the window (inclusive) focusY is not touched at all, so it stays bit-identical.
    if (feet < bottom) state.focusY = feet + settings.airWindowBelow;
    else if (feet > top) state.focusY = feet - settings.airWindowHeight;
  }

  const lookDown = !input.grounded && input.velocityY < 0 &&
    state.airborneSeconds > settings.fallLookDownAfterSeconds + TIME_EPSILON;
  // Fall look-down speed (m/s): the full offset in fallLookDownSeconds.
  const fallSpeed = settings.fallLookDown / Math.max(settings.fallLookDownSeconds, MIN_SECONDS);
  state.fallOffset = moveToward(
    state.fallOffset,
    lookDown ? -settings.fallLookDown : 0,
    fallSpeed * dt,
  );
}

/** How far the bounds clamp moves the X view center (0 without bounds or inside them). */
function boundsGoalX(state: SideScrollerFraming, input: SideScrollerInput): number {
  const bounds = input.bounds;
  if (bounds === undefined) return 0;
  const center = state.focusX + state.lookAheadX;
  return clampedCenter(center, bounds.min.x, bounds.max.x, input.viewHalfWidth) - center;
}

/** How far the bounds clamp moves the Y view center (0 without bounds or inside them). */
function boundsGoalY(
  state: SideScrollerFraming,
  input: SideScrollerInput,
  settings: SideScrollerSettings,
): number {
  const bounds = input.bounds;
  if (bounds === undefined) return 0;
  const center = state.focusY + settings.verticalOffset + state.fallOffset;
  return clampedCenter(center, bounds.min.y, bounds.max.y, input.viewHalfHeight) - center;
}

/** `center` limited to [min + half, max − half]; the bounds' middle when the view is larger than them. */
function clampedCenter(center: number, min: number, max: number, half: number): number {
  const low = min + half;
  const high = max - half;
  if (low > high) return (min + max) / 2;
  return center < low ? low : center > high ? high : center;
}

/** `value` moved toward `goal` by at most `step`. */
function moveToward(value: number, goal: number, step: number): number {
  if (value < goal) return Math.min(value + step, goal);
  if (value > goal) return Math.max(value - step, goal);
  return value;
}
