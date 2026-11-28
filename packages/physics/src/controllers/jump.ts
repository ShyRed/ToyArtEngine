/**
 * Jumps of Character Controllers (PHY-10; M02 contract §5.5 steps 6, 7 and 9b): the press rule
 * (buffer window, each press used once), coyote time, the launch (with the carrier's momentum),
 * variable jump height, apex hang, fall gravity and the fall speed caps. Pure functions over
 * Component data; nothing allocates.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type {
  CharacterIntentData,
  CharacterRuntime,
  CharacterStateData,
  CharacterStepEnv,
  CharacterStepIO,
  MovementKnobs,
} from "./step_context.ts";

/** Gravity and fixed delta of one Tick (`CharacterRuntime`). */
export interface VerticalStep {
  /** Rising gravity of the main jump, m/s² (positive). */
  readonly gravity: number;
  readonly dt: number;
}

/** How a jump started (`characterJumped.kind`). */
export type JumpKind = "ground" | "coyote" | "buffered" | "air" | "wall";

/**
 * `jumpPress(T)` of §5.5: a press stamp `p` is usable in Tick `T` when it is not in the future, not
 * used yet (`p > jumpConsumedTick`) and at most `bufferTicks` old (inclusive window).
 */
export function jumpPress(
  intent: Readonly<CharacterIntentData>,
  state: Readonly<CharacterStateData>,
  tick: number,
  bufferTicks: number,
): boolean {
  const p = intent.jumpPressedTick;
  return p >= 0 && p <= tick && p > state.jumpConsumedTick && tick - p <= bufferTicks;
}

/** Coyote time: the last grounded Tick is at most `coyoteTicks` ago (and no jump since, which sets it to -1). */
export function withinCoyote(
  state: Readonly<CharacterStateData>,
  tick: number,
  coyoteTicks: number,
): boolean {
  return state.lastGroundedTick >= 0 && tick - state.lastGroundedTick <= coyoteTicks;
}

/**
 * `launch(kind, speed)` of §5.5 on `runtime.velocity`: vertical speed `speed`; with the
 * controller's `inheritPlatformVelocity` and a carrier velocity, the carrier's horizontal velocity
 * (Z only when not lane-locked) and its upward speed are added; the jump bookkeeping is reset and
 * `characterJumped` is emitted.
 */
export function launch(
  io: CharacterStepIO,
  runtime: CharacterRuntime,
  env: CharacterStepEnv,
  kind: JumpKind,
  speed: number,
  carrierVelocity: Readonly<Vec3> | null,
): void {
  const { state, intent } = io;
  const velocity = runtime.velocity;
  velocity.y = speed;
  if (io.controller.inheritPlatformVelocity && carrierVelocity !== null) {
    velocity.x += carrierVelocity.x;
    if (!runtime.lockZ) velocity.z += carrierVelocity.z;
    velocity.y += Math.max(0, carrierVelocity.y);
  }
  startJump(state, intent, env.time.tick);
  state.lastGroundedTick = -1;
  state.grounded = false;
  state.mode = "airborne";
  env.events.emit("characterJumped", { entity: io.entity, kind });
}

/** Jump bookkeeping shared by every jump kind (the wall jump included). */
export function startJump(
  state: CharacterStateData,
  intent: Readonly<CharacterIntentData>,
  tick: number,
): void {
  state.jumping = true;
  state.jumpCutDone = false;
  state.jumpConsumedTick = intent.jumpPressedTick;
  state.jumpedTick = tick;
}

/**
 * §5.5 step 7 on `velocity.y`: the release cut (once, while rising from a jump), gravity scaled
 * by the apex hang or the fall multiplier (or vy = 0 while grounded and not jumping), the wall
 * slide and max fall caps, and the end of `jumping` once falling faster than the apex threshold.
 */
export function applyVerticalVelocity(
  velocity: Vec3,
  state: CharacterStateData,
  intent: Readonly<CharacterIntentData>,
  knobs: Readonly<MovementKnobs>,
  step: VerticalStep,
): void {
  const jump = knobs.jump;
  let vy = velocity.y;
  if (state.jumping && vy > 0 && !intent.jump && !state.jumpCutDone) {
    vy *= jump.releaseVelocityScale;
    state.jumpCutDone = true;
  }
  if (state.grounded && !state.jumping) {
    vy = 0;
  } else {
    let scale = 1;
    if (state.jumping && intent.jump && Math.abs(vy) < jump.apexSpeedThreshold) {
      scale = jump.apexGravityMultiplier;
    } else if (vy <= 0) {
      scale = jump.fallGravityMultiplier;
    }
    vy -= step.gravity * scale * step.dt;
  }
  if (state.mode === "wallSlide") vy = Math.max(vy, -knobs.wall.slideSpeed);
  vy = Math.max(vy, -knobs.air.maxFallSpeed);
  if (state.jumping && vy < -jump.apexSpeedThreshold) state.jumping = false;
  velocity.y = vy;
}
