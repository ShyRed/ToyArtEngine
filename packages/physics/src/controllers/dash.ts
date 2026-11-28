/**
 * Dash of Character Controllers (PHY-11; M02 contract §5.2, §5.5 step 3): a fixed-speed burst of
 * `duration` along the dash direction with no gravity, a cooldown from the dash start, a number of
 * air dashes before landing, and a clamp to `ground.maxSpeed` when it ends. Pure; nothing allocates.
 *
 * @module
 */

import { type TickTime, timer, type Vec3 } from "@toyart/core";
import { facingDirection } from "./horizontal.ts";
import type { CharacterIntentData, CharacterStateData, MovementKnobs } from "./step_context.ts";

/**
 * True when the dash press of this Tick starts a dash: `dash.enabled`, a press stamped exactly
 * this Tick and not used yet, the cooldown over, not already dashing, and grounded or with an air
 * dash left.
 */
export function dashStarts(
  knobs: Readonly<MovementKnobs>,
  state: Readonly<CharacterStateData>,
  intent: Readonly<CharacterIntentData>,
  tick: number,
): boolean {
  const dp = intent.dashPressedTick;
  return knobs.dash.enabled && dp === tick && dp > state.dashConsumedTick &&
    tick >= state.dashReadyTick && state.mode !== "dash" &&
    (state.grounded || state.airDashesUsed < knobs.dash.airDashes);
}

/**
 * The dash direction of §5.2 into `out` (unit, y = 0): platformer the facing side (±X; the wish
 * side when there is a wish), planar modes the wish direction, else the facing.
 */
export function dashDirection(
  out: Vec3,
  knobs: Readonly<MovementKnobs>,
  wish: Readonly<Vec3>,
  facingYawDeg: number,
): Vec3 {
  out.y = 0;
  if (knobs.mode === "platformer") {
    const side = wish.x !== 0
      ? Math.sign(wish.x)
      : (facingDirection(out, facingYawDeg).x >= 0 ? 1 : -1);
    out.x = side;
    out.y = 0;
    out.z = 0;
    return out;
  }
  const length = Math.sqrt(wish.x * wish.x + wish.z * wish.z);
  if (length > 0) {
    out.x = wish.x / length;
    out.z = wish.z / length;
    return out;
  }
  return facingDirection(out, facingYawDeg);
}

/** Starts the dash (§5.5 step 3): velocity, end and ready Ticks, air dash count, press used. */
export function startDash(
  velocity: Vec3,
  state: CharacterStateData,
  intent: Readonly<CharacterIntentData>,
  knobs: Readonly<MovementKnobs>,
  direction: Readonly<Vec3>,
  time: TickTime,
): void {
  const dash = knobs.dash;
  state.dashDirection.x = direction.x;
  state.dashDirection.y = 0;
  state.dashDirection.z = direction.z;
  state.dashEndTick = timer.start(time, dash.duration);
  state.dashReadyTick = timer.start(time, dash.cooldown);
  if (!state.grounded) state.airDashesUsed += 1;
  state.dashConsumedTick = intent.dashPressedTick;
  state.mode = "dash";
  state.jumping = false;
  dashVelocity(velocity, state, knobs);
}

/** While dashing: velocity = dashDirection · speed, vertical 0. */
export function dashVelocity(
  velocity: Vec3,
  state: Readonly<CharacterStateData>,
  knobs: Readonly<MovementKnobs>,
): void {
  velocity.x = state.dashDirection.x * knobs.dash.speed;
  velocity.y = 0;
  velocity.z = state.dashDirection.z * knobs.dash.speed;
}

/** The first Tick after a dash: the horizontal speed along the dash direction is clamped to `ground.maxSpeed`. */
export function endDash(
  velocity: Vec3,
  state: Readonly<CharacterStateData>,
  knobs: Readonly<MovementKnobs>,
): void {
  const along = velocity.x * state.dashDirection.x + velocity.z * state.dashDirection.z;
  const maxSpeed = knobs.ground.maxSpeed;
  if (along > maxSpeed) {
    const excess = along - maxSpeed;
    velocity.x -= state.dashDirection.x * excess;
    velocity.z -= state.dashDirection.z * excess;
  }
}
