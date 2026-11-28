/**
 * Knockback and hit-stun of Character Controllers (PHY-18; M02 contract §5.5 step 2, §6.4).
 *
 * `knockbackCharacter` is the one writer of a knockback into `characterState`; `applyKnockback` and
 * `explode` (impulses.ts) call it with the stun end Tick. The state machine then ignores move,
 * jump and dash until `stunEndTick`, discards presses made meanwhile, and lets the character fly
 * under gravity while its horizontal speed decays.
 *
 * @module
 */

import type { ComponentData, Vec3 } from "@toyart/core";
import type { CharacterState } from "../components/character_state.ts";

/** Component data of `characterState`. */
type CharacterStateData = ComponentData<typeof CharacterState>;

/**
 * Knockback with hit-stun: `velocity` replaces `state.velocity` (so a knockback reads the same every
 * time), `mode` becomes `stunned` until `stunEndTick`, and jump and dash state are cancelled. An
 * upward knockback also leaves the ground at once (no coyote jump afterwards), so gravity carries
 * the character from the next Tick instead of the grounded rule zeroing its vertical speed.
 */
export function knockbackCharacter(
  state: CharacterStateData,
  velocity: Readonly<Vec3>,
  stunEndTick: number,
): void {
  state.velocity.x = velocity.x;
  state.velocity.y = velocity.y;
  state.velocity.z = velocity.z;
  state.mode = "stunned";
  state.stunEndTick = stunEndTick;
  state.jumping = false;
  state.jumpCutDone = false;
  state.dashEndTick = -1;
  if (velocity.y > 0) leaveGround(state);
}

/**
 * The character leaves the ground at once because something launched it upward (knockback,
 * `applyImpulse`): not grounded, no ground, no coyote jump afterwards, no platform velocity, and
 * mode airborne unless it is dashing or stunned. Gravity carries it from the next Tick instead of
 * the grounded rule zeroing its vertical speed.
 */
export function leaveGround(state: CharacterStateData): void {
  state.grounded = false;
  state.ground = null;
  state.lastGroundedTick = -1;
  state.platformVelocity.x = 0;
  state.platformVelocity.y = 0;
  state.platformVelocity.z = 0;
  if (state.mode !== "dash" && state.mode !== "stunned") state.mode = "airborne";
}

/** True while the character is in hit-stun at Tick `tick` (§5.5 step 2). */
export function isStunned(state: Readonly<CharacterStateData>, tick: number): boolean {
  return tick < state.stunEndTick;
}

/**
 * Step 2 bookkeeping while stunned: presses made during the stun are discarded (marked consumed),
 * so a button mashed during a hit never fires when the stun ends.
 */
export function discardPressesDuringStun(
  state: CharacterStateData,
  jumpPressedTick: number,
  dashPressedTick: number,
): void {
  if (jumpPressedTick > state.jumpConsumedTick) state.jumpConsumedTick = jumpPressedTick;
  if (dashPressedTick > state.dashConsumedTick) state.dashConsumedTick = dashPressedTick;
}
