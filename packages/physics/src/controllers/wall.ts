/**
 * Wall slide and wall jump of platformer Character Controllers (PHY-10; M02 contract §5.2,
 * §5.5 steps 6 and 9). Planar modes never wall-slide: the KCC slides them along walls. Pure;
 * nothing allocates.
 *
 * @module
 */

import { type EntityId, type TickTime, timer, type Vec3 } from "@toyart/core";
import { launchSpeedFor } from "../jump_physics.ts";
import { startJump, type VerticalStep } from "./jump.ts";
import type {
  CharacterEventSink,
  CharacterIntentData,
  CharacterStateData,
  MovementKnobs,
} from "./step_context.ts";

/**
 * True when a usable press may wall-jump (§5.5 step 6): platformer mode, `wall.enabled`, not
 * grounded, and wall-sliding or touching a wall in the previous Tick.
 */
export function canWallJump(
  knobs: Readonly<MovementKnobs>,
  state: Readonly<CharacterStateData>,
): boolean {
  return knobs.mode === "platformer" && knobs.wall.enabled && !state.grounded &&
    (state.mode === "wallSlide" || state.wallSide !== 0);
}

/**
 * The wall jump: away from the wall at `jumpAwaySpeed`, up with the launch speed of
 * `wall.jumpHeight` under the rising gravity, horizontal input locked for `inputLockTime`.
 */
export function wallJump(
  entity: EntityId,
  velocity: Vec3,
  state: CharacterStateData,
  intent: Readonly<CharacterIntentData>,
  knobs: Readonly<MovementKnobs>,
  step: VerticalStep,
  time: TickTime,
  events: CharacterEventSink,
): void {
  velocity.x = -state.wallSide * knobs.wall.jumpAwaySpeed;
  velocity.y = launchSpeedFor(step.gravity, knobs.wall.jumpHeight, step.dt);
  state.wallJumpLockEndTick = timer.start(time, knobs.wall.inputLockTime);
  startJump(state, intent, time.tick);
  state.grounded = false;
  state.mode = "airborne";
  events.emit("characterJumped", { entity, kind: "wall" });
}

/** `wallSide` from this Tick's wall contact: −sign(normal.x) in platformer mode, else 0. */
export function wallSideFrom(
  knobs: Readonly<MovementKnobs>,
  result: Readonly<{ wallNormalX: number }>,
): number {
  const normalX = result.wallNormalX;
  if (knobs.mode !== "platformer" || normalX === 0) return 0;
  return normalX > 0 ? -1 : 1;
}

/**
 * Wall slide (§5.5 step 9): platformer, `wall.enabled`, a wall contact, falling (`vy < 0`) and the
 * wish pointing into the wall.
 */
export function wallSlides(
  knobs: Readonly<MovementKnobs>,
  wallSide: number,
  velocity: Readonly<Vec3>,
  wish: Readonly<Vec3>,
): boolean {
  return knobs.mode === "platformer" && knobs.wall.enabled && wallSide !== 0 && velocity.y < 0 &&
    Math.sign(wish.x) === wallSide;
}
