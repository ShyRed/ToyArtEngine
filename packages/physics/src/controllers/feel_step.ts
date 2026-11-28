/**
 * `stepCharacter`: the per-Tick state machine of one Character Controller (PHY-09..PHY-12,
 * PHY-18; M02 contract §5.5). Steps, in this order:
 *
 * 1. Read: clamp `move`; the carrier (the driven body stood on) and its carry this Tick.
 * 2. Stun: presses discarded, input ignored, horizontal decay, gravity, then the move.
 * 3. Dash: start, hold (no gravity), clamp when it ends.
 * 4. Horizontal velocity toward the wish (locked after a wall jump).
 * 5. Wall memory: `wallSide` is still the previous Tick's.
 * 6. Jump: drop-through, ground/coyote, wall jump, air jump (first match).
 * 7. Vertical velocity: release cut, apex hang, fall gravity, caps.
 * 8. Move through `PhysicsBackend.moveCharacter` (two passes, no downward stick). In the Tick a
 *    jump launches from a carrier, the carrier's velocity is already in the launch, so the carry
 *    pass is skipped (one carry, not two; §5.5 implementation note).
 * 9. Resolve: grounded, blocked velocity, landing and the buffered landing jump, ground fields,
 *    walk-off momentum, mode.
 * 10. Facing. 11. Write.
 *
 * Every input is Component data (`characterController`, `characterIntent`, `characterState`) plus
 * the start pose; every output is `characterState`, the next position and character events. The
 * intent is never written (invariant P7), so stepping twice from copies of the same data gives
 * bit-identical results. Nothing allocates per Tick except event payloads: helpers get objects,
 * never loose fractional numbers (see horizontal.ts).
 *
 * @module
 */

import { type EntityId, timer } from "@toyart/core";
import { launchSpeedFor } from "../jump_physics.ts";
import { carrierRotationDelta, carryDelta } from "../platforms/carry.ts";
import { dashDirection, dashStarts, dashVelocity, endDash, startDash } from "./dash.ts";
import { accelerateHorizontal, clampMove, updateFacing, wishVelocity } from "./horizontal.ts";
import { applyVerticalVelocity, type JumpKind, jumpPress, launch, withinCoyote } from "./jump.ts";
import {
  type CharacterRuntime,
  type CharacterStepEnv,
  type CharacterStepIO,
  copyChanged,
  ZERO_VEC3,
} from "./step_context.ts";
import { discardPressesDuringStun } from "./stun.ts";
import { canWallJump, wallJump, wallSideFrom, wallSlides } from "./wall.ts";

/** `move.y` below this is "down" (drop-through with a jump press, §5.2). */
const DOWN_THRESHOLD = -0.5;
const RAD = 180 / Math.PI;

/** Runs one Tick of one character (§5.5). See the module doc for the order. */
export function stepCharacter(
  io: CharacterStepIO,
  runtime: CharacterRuntime,
  env: CharacterStepEnv,
): void {
  const { controller, intent, state } = io;
  const knobs = controller.movement;
  const tick = env.time.tick;
  runtime.prepare(knobs, env);
  const lockZ = runtime.lockZ;

  const velocity = runtime.velocity;
  velocity.x = state.velocity.x;
  velocity.y = state.velocity.y;
  velocity.z = lockZ ? 0 : state.velocity.z;
  clampMove(runtime.move, intent.move);
  // Airborne at the start (a spawned character is grounded-mode but not grounded yet: no landing).
  const wasAirborne = !state.grounded && state.mode !== "grounded";

  // 1. The carrier: the driven body under a grounded character, and its carry this Tick.
  const carrier = readCarrier(io, runtime, env);

  // 2.-7. Velocity for this Tick's move.
  const stunned = tick < state.stunEndTick;
  const jumpFired = stunned ? stunVelocity(io, runtime) : ownVelocity(io, runtime, env, carrier);

  // 8. Move: own movement plus the carry, no downward stick.
  const request = runtime.request;
  if (jumpFired && carrier !== null) {
    const carry = request.carry; // launch() added the carrier's velocity to the own movement
    carry.x = carry.y = carry.z = 0;
  }
  const desired = request.desired;
  desired.x = velocity.x * runtime.dt;
  desired.y = velocity.y * runtime.dt;
  desired.z = lockZ ? 0 : velocity.z * runtime.dt;
  request.carrier = carrier;
  request.lockZ = lockZ;
  runtime.oneWayVelocityY = velocity.y;
  runtime.oneWayDropThrough = tick < state.dropThroughEndTick;
  env.mover.moveCharacter(request, runtime.result);
  const after = runtime.after;
  const applied = runtime.result.applied;
  after.x = io.position.x + applied.x;
  after.y = io.position.y + applied.y;
  after.z = io.position.z + (lockZ ? 0 : applied.z);

  // 9.-11.
  resolveMove(io, runtime, env, carrier, wasAirborne, stunned, jumpFired);
  updateFacing(state, knobs, runtime.wish, runtime);
  if (lockZ) velocity.z = 0;
  copyChanged(state.velocity, velocity);
  io.nextPosition.x = after.x;
  io.nextPosition.y = after.y;
  io.nextPosition.z = after.z;
}

/**
 * §5.5 step 1: when grounded on a driven body, its carry at the start position (Z dropped when
 * lane-locked), its velocity there (`runtime.carrierVelocity`) and its yaw delta; returns the
 * carrier or null (carry, velocity and yaw delta zero).
 */
function readCarrier(
  io: CharacterStepIO,
  runtime: CharacterRuntime,
  env: CharacterStepEnv,
): EntityId | null {
  const state = io.state;
  const carry = runtime.request.carry;
  const velocity = runtime.carrierVelocity;
  carry.x = carry.y = carry.z = 0;
  velocity.x = velocity.y = velocity.z = 0;
  runtime.carrierYawDeg = 0;
  if (
    !state.grounded || state.ground === null ||
    !env.mover.readDrivenPoses(state.ground, runtime.c0, runtime.q0, runtime.c1, runtime.q1)
  ) return null;
  carryDelta(carry, io.position, runtime.c0, runtime.q0, runtime.c1, runtime.q1);
  if (runtime.lockZ) carry.z = 0;
  velocity.x = carry.x / runtime.dt;
  velocity.y = carry.y / runtime.dt;
  velocity.z = carry.z / runtime.dt;
  // Yaw of the rotation delta (as quat.yawOf, inlined: no boxed return value).
  const q = carrierRotationDelta(runtime.dq, runtime.q0, runtime.q1);
  runtime.carrierYawDeg = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)) *
    RAD;
  return state.ground;
}

/** §5.5 step 2 while stunned: presses discarded, no wish, horizontal decay, gravity. Never jumps. */
function stunVelocity(io: CharacterStepIO, runtime: CharacterRuntime): boolean {
  const { intent, state } = io;
  const knobs = io.controller.movement;
  const wish = runtime.wish;
  wish.x = wish.y = wish.z = 0;
  discardPressesDuringStun(state, intent.jumpPressedTick, intent.dashPressedTick);
  accelerateHorizontal(runtime.velocity, wish, knobs, state.grounded, runtime);
  applyVerticalVelocity(runtime.velocity, state, intent, knobs, runtime);
  return false;
}

/** §5.5 steps 3-7 when not stunned; returns true when a jump launched. */
function ownVelocity(
  io: CharacterStepIO,
  runtime: CharacterRuntime,
  env: CharacterStepEnv,
  carrier: EntityId | null,
): boolean {
  const { intent, state } = io;
  const knobs = io.controller.movement;
  const tick = env.time.tick;
  const velocity = runtime.velocity;
  const wish = runtime.wish;
  if (state.mode === "stunned") state.mode = state.grounded ? "grounded" : "airborne";
  wish.x = wish.y = wish.z = 0;
  if (tick >= state.wallJumpLockEndTick) {
    wishVelocity(wish, knobs, runtime.move, intent, runtime.lockZ);
  }
  if (dashStarts(knobs, state, intent, tick)) {
    const direction = dashDirection(runtime.dashDirection, knobs, wish, state.facingYawDeg);
    startDash(velocity, state, intent, knobs, direction, env.time);
  }
  if (state.mode === "dash" && tick < state.dashEndTick) {
    dashVelocity(velocity, state, knobs);
    return false;
  }
  if (state.mode === "dash") {
    endDash(velocity, state, knobs);
    state.mode = state.grounded ? "grounded" : "airborne";
  }
  accelerateHorizontal(velocity, wish, knobs, state.grounded, runtime);
  const jumped = startJumps(io, runtime, env, carrier);
  applyVerticalVelocity(velocity, state, intent, knobs, runtime);
  return jumped;
}

/** §5.5 step 6 (first match wins); returns true when a jump launched. */
function startJumps(
  io: CharacterStepIO,
  runtime: CharacterRuntime,
  env: CharacterStepEnv,
  carrier: EntityId | null,
): boolean {
  const { entity, controller, intent, state } = io;
  const knobs = controller.movement;
  const time = env.time;
  const tick = time.tick;
  const pressed = jumpPress(intent, state, tick, runtime.bufferTicks);
  const press = intent.jumpPressedTick;
  const velocity = runtime.velocity;
  const carrierVelocity = carrier === null ? null : runtime.carrierVelocity;
  if (
    pressed && press === tick && runtime.move.y < DOWN_THRESHOLD && state.grounded &&
    state.ground !== null && env.isOneWay(state.ground)
  ) {
    state.dropThroughEndTick = timer.start(time, knobs.jump.dropThroughTime);
    state.jumpConsumedTick = press;
    return false;
  }
  const coyote = withinCoyote(state, tick, runtime.coyoteTicks);
  if (pressed && knobs.jump.enabled && (state.grounded || coyote)) {
    const kind: JumpKind = state.grounded ? (press === tick ? "ground" : "buffered") : "coyote";
    launch(io, runtime, env, kind, runtime.jumpSpeed, carrierVelocity);
    return true;
  }
  if (pressed && canWallJump(knobs, state)) {
    wallJump(entity, velocity, state, intent, knobs, runtime, time, env.events);
    return true;
  }
  if (
    press === tick && press > state.jumpConsumedTick && !state.grounded && knobs.jump.enabled &&
    state.airJumpsUsed < knobs.jump.airJumps
  ) {
    const speed = launchSpeedFor(runtime.gravity, knobs.jump.airJumpHeight, runtime.dt);
    launch(io, runtime, env, "air", speed, null);
    state.airJumpsUsed += 1;
    return true;
  }
  return false;
}

/**
 * §5.5 step 9: grounded rule, blocked velocity, landing (a) and the buffered landing jump (b),
 * ground fields or walk-off momentum, wall side and mode.
 */
function resolveMove(
  io: CharacterStepIO,
  runtime: CharacterRuntime,
  env: CharacterStepEnv,
  carrier: EntityId | null,
  wasAirborne: boolean,
  stunned: boolean,
  jumpedBeforeMove: boolean,
): void {
  const { entity, controller, intent, state } = io;
  const knobs = controller.movement;
  const tick = env.time.tick;
  const lockZ = runtime.lockZ;
  const velocity = runtime.velocity;
  const result = runtime.result;
  const verticalBeforeMove = velocity.y;
  const grounded = result.kccGrounded && verticalBeforeMove <= 0;
  let jumpFired = jumpedBeforeMove;

  // In the air a blocking wall removes the speed into it, so pushing into a wall never accumulates
  // speed. On the ground the KCC blocks the move itself and keeps the speed, because a step being
  // autostepped reports the same wall normal (implementation note in §5.5).
  if (lockZ && !grounded && result.wallNormalX !== 0) {
    const into = velocity.x * result.wallNormalX;
    if (into < 0) velocity.x -= result.wallNormalX * into;
  }
  if (result.ceiling && velocity.y > 0) velocity.y = 0;
  const ground = grounded ? (result.ground ?? state.ground) : null;

  if (grounded && wasAirborne) {
    env.events.emit("characterLanded", {
      entity,
      speed: Math.max(0, -verticalBeforeMove),
      ground,
    });
    state.landedTick = tick;
    state.airJumpsUsed = 0;
    state.airDashesUsed = 0;
    velocity.y = 0;
    state.jumping = false;
    if (state.mode !== "dash" && state.mode !== "stunned") state.mode = "grounded";
    // (b) A press buffered before landing fires in the landing Tick itself.
    if (
      !stunned && state.mode !== "dash" && knobs.jump.enabled &&
      jumpPress(intent, state, tick, runtime.bufferTicks)
    ) {
      const groundMotion = groundVelocity(env, runtime, ground);
      launch(io, runtime, env, "buffered", runtime.jumpSpeed, groundMotion);
      jumpFired = true;
    }
  }

  if (grounded && !jumpFired) {
    state.grounded = true;
    state.lastGroundedTick = tick;
    state.ground = ground;
    if (result.ground !== null) {
      copyChanged(state.groundNormal, result.groundNormal);
    }
    const groundY = io.worldY + result.applied.y - controller.height / 2;
    if (state.groundY !== groundY) state.groundY = groundY;
    copyChanged(state.platformVelocity, groundVelocity(env, runtime, ground) ?? ZERO_VEC3);
  } else {
    state.grounded = false;
    state.ground = null;
    copyChanged(state.platformVelocity, ZERO_VEC3);
    if (carrier !== null && !jumpFired && controller.inheritPlatformVelocity) {
      const carried = runtime.carrierVelocity;
      velocity.x += carried.x;
      if (!lockZ) velocity.z += carried.z;
      velocity.y += Math.max(0, carried.y);
    }
  }

  const wallSide = wallSideFrom(knobs, result);
  state.wallSide = wallSide;
  if (stunned) state.mode = "stunned";
  else if (state.mode === "dash" && tick < state.dashEndTick) state.mode = "dash";
  else if (state.grounded) state.mode = "grounded";
  else state.mode = wallSlides(knobs, wallSide, velocity, runtime.wish) ? "wallSlide" : "airborne";
}

/** The velocity of a driven ground at the position after the move (lane-locked: no Z); null when not driven. */
function groundVelocity(
  env: CharacterStepEnv,
  runtime: CharacterRuntime,
  ground: EntityId | null,
): CharacterRuntime["landingVelocity"] | null {
  if (ground === null) return null;
  if (!env.mover.readDrivenPoses(ground, runtime.c0, runtime.q0, runtime.c1, runtime.q1)) {
    return null;
  }
  const out = runtime.landingVelocity;
  carryDelta(out, runtime.after, runtime.c0, runtime.q0, runtime.c1, runtime.q1);
  out.x /= runtime.dt;
  out.y /= runtime.dt;
  out.z = runtime.lockZ ? 0 : out.z / runtime.dt;
  return out;
}
