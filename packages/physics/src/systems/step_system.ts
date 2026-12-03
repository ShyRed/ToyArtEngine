/**
 * System `physics.step` (tick; labels `physics`, `phaseEnd`; after `physics.controllers`; M02
 * contract §4.8, §4.9): queued impulses, driven-body velocities, the one-way cache, then
 * `world.step(eventQueue, hooks)` (inside the backend); then this Tick's trigger and contact events
 * are sorted, capped and emitted, and `stats` updated.
 *
 * @module
 */

import { defineSystem } from "@toyart/core";
import type { PhysicsWorldState } from "../physics_world_state.ts";

/** physics.step: one Rapier step per Tick and this Tick's trigger and contact events. */
export const stepSystem = defineSystem({
  phase: "tick",
  after: ["physics.controllers"],
  labels: ["physics", "phaseEnd"],
  doc:
    "Steps Rapier once (with the event queue and the hooks object) and emits this Tick's trigger and contact events, sorted and capped.",
  run: (world, ctx) => {
    const state = world.resource("physics") as PhysicsWorldState;
    const backend = state.backend;
    if (backend === null) return;
    try {
      backend.step();
    } catch (cause) {
      state.handleFailure(ctx.time.tick, cause);
    }
    state.delivery.deliver(
      backend.events,
      ctx.events,
      state.options.maxContactEventsPerTick,
      ctx.time.tick,
      Math.round(1 / ctx.time.fixedDelta),
      ctx.log,
    );
    state.copyStats();
    state.endTickStats();
  },
});
