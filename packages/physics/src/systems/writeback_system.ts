/**
 * System `physics.writeback` (postTick; label `physicsWriteback`; M02 contract §4.9, §7.1):
 * Rapier poses and velocities back into `transform` and `rigidBody` (never a locked axis), and
 * characters' `transform` from the move and `characterState.facingYawDeg`. Runs before
 * `render.snapshot`, so render interpolates bodies with no physics code of its own.
 *
 * @module
 */

import { defineSystem } from "@toyart/core";
import type { PhysicsWorldState } from "../physics_world_state.ts";
import { writeBackAll } from "../sync/writeback.ts";

/** physics.writeback: Rapier -> Components, before render.snapshot and gameplay postTick Systems. */
export const writebackSystem = defineSystem({
  phase: "postTick",
  labels: ["physicsWriteback"],
  doc:
    "Writes simulated poses and velocities back to transform and rigidBody (never a locked axis).",
  run: (world, ctx) => {
    const state = world.resource("physics") as PhysicsWorldState;
    const backend = state.backend;
    if (backend === null) return;
    try {
      writeBackAll(state.queries, backend, state.origin.position);
    } catch (cause) {
      state.handleFailure(ctx.time.tick, cause);
    }
  },
});
