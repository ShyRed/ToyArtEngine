/**
 * System `physics.debugHeld` (preRender, last; M08 contract §15.2): while Ticks are held (Edit
 * Mode, a Level load) `physics.debugDraw` never runs, so the physics debug view would freeze at the
 * last Tick. This System rebuilds it every Frame instead, so collider edits show at once:
 *
 * 1. Only while `time.holds` is not empty, `debugDraw.enabled` and `physics.debugView` are on and
 *    the backend is ready; otherwise it does nothing (Play Mode is unchanged, invariant E10).
 * 2. Applies the Component changes to the physics world without stepping (`applyComponentsNow`,
 *    the body of `physics.syncNow()`): rebuilds, teleports, one-way tops. Nothing is written to
 *    Components.
 * 3. Once per hold, the Tick-lifetime shapes of the last Tick are cleared (they show where the
 *    colliders were before the hold); then the view is drawn into the Frame lifetime, which core
 *    clears after every Frame.
 *
 * Step 3 reaches the debug draw recorder's `clear("tick")`, which `DebugDraw` does not declare
 * (core keeps it internal): see the Implementation note in M08 §15.2.
 *
 * @module
 */

import { type DebugDraw, defineSystem } from "@toyart/core";
import type { PhysicsWorldState } from "../physics_world_state.ts";
import { drawPhysicsDebug } from "../systems/debug_system.ts";

/** The recorder behind `ctx.debug` (core's `DebugDrawInternal`), read structurally. */
interface ClearableDebugDraw extends DebugDraw {
  clear?(lifetime: "tick" | "frame"): void;
}

/** The Tick whose Tick-lifetime shapes were cleared last (per World). */
const clearedAtTick = new WeakMap<object, number>();

/** physics.debugHeld: the physics debug view while Ticks are held (see the module doc). */
export const debugWhileHeldSystem = defineSystem({
  phase: "preRender",
  // Last in preRender (after render.cull and style.debugDraw), so the M05 schedule numbers stay.
  labels: ["phaseEnd"],
  doc:
    "While Ticks are held, applies collider and transform edits to the physics world without stepping and redraws the physics debug view every Frame.",
  run: (world, ctx) => {
    const state = world.resource("physics") as PhysicsWorldState;
    const time = world.resource("time");
    if (time.holds.length === 0 || state.backend === null) return;
    if (!state.debugView || !ctx.debug.enabled) return;
    state.applyComponentsNow();
    const debug = ctx.debug as ClearableDebugDraw;
    if (clearedAtTick.get(state) !== time.tick) {
      clearedAtTick.set(state, time.tick);
      debug.clear?.("tick");
    }
    drawPhysicsDebug(world, state, debug, time.tick);
  },
});
