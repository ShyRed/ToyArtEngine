/**
 * Teleport (M02 contract §6.5): the guessable way to respawn, use portals and checkpoints. Writes
 * `transform` at once; the body follows in the next `physics.sync` (or `settle()`), and queries see
 * the new pose after the next Rapier step (invariant P4).
 *
 * @module
 */

import type { EntityId, Quat, ValidationProblem, Vec3, World } from "@toyart/core";
import { physicsErrors } from "./physics_errors.ts";
import { checkFiniteNumber, checkFiniteVec, physicsStateOf } from "./physics_helpers_shared.ts";
import type {} from "./components/character_state.ts";
import type {} from "./sync/slot_record.ts";

/** Options of {@link teleport}. */
export interface TeleportOptions {
  /** New rotation. Default: keep the current rotation. */
  readonly rotation?: Readonly<Quat>;
  /** Default false: rigidBody.velocity/angularVelocity and characterState.velocity are zeroed. */
  readonly keepVelocity?: boolean;
}

/**
 * Moves an Entity with a body or Character Controller (respawn, portal, checkpoint). Writes
 * transform at once; the body follows in the next physics.sync (or settle). Clears ground, carry,
 * coyote and lane state: characterState.grounded = false, ground = null, lastGroundedTick = -1,
 * platformVelocity = 0, jumping = false, mode = airborne (unless stunned); a Z-locked body's lane
 * becomes the new z.
 */
export function teleport(
  world: World,
  entity: EntityId,
  position: Readonly<Vec3>,
  options: TeleportOptions = {},
): void {
  const problems: ValidationProblem[] = [];
  checkFiniteVec(position, "position", problems);
  const rotation = options.rotation;
  if (rotation !== undefined) {
    checkFiniteVec(rotation, "options.rotation", problems);
    checkFiniteNumber(rotation.w, "options.rotation.w", problems);
  }
  if (problems.length > 0) {
    throw physicsErrors.invalidPhysicsHelperArguments({ helper: "teleport()" }, problems);
  }
  const target = world.get(entity);
  const transform = target?.transform;
  if (target === undefined || transform === undefined) return;
  transform.position.x = position.x;
  transform.position.y = position.y;
  transform.position.z = position.z;
  if (rotation !== undefined) {
    transform.rotation.x = rotation.x;
    transform.rotation.y = rotation.y;
    transform.rotation.z = rotation.z;
    transform.rotation.w = rotation.w;
  }
  const record = physicsStateOf(world).backend?.record(entity);
  if (record !== undefined) record.teleportPending = true;
  const keep = options.keepVelocity === true;
  const body = target.rigidBody;
  if (body !== undefined && !keep) {
    body.velocity.x = body.velocity.y = body.velocity.z = 0;
    body.angularVelocity.x = body.angularVelocity.y = body.angularVelocity.z = 0;
  }
  const state = target.characterState;
  if (state === undefined) return;
  if (!keep) state.velocity.x = state.velocity.y = state.velocity.z = 0;
  state.grounded = false;
  state.ground = null;
  state.lastGroundedTick = -1;
  state.platformVelocity.x = state.platformVelocity.y = state.platformVelocity.z = 0;
  state.jumping = false;
  if (state.mode !== "stunned") state.mode = "airborne";
}
