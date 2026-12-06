/**
 * Hit-stop (M16 contract §8, ADR 0103): a landed hit freezes the action for a moment. Offline,
 * `time.hold("kit.hitStop")` stops Ticks (at most one hold at a time) and the Frame System
 * `kitCombat.hitStop` releases it after `hitStopMs` of real time. Online a Room cannot pause for one
 * client, so the hit is presentation only: `squash(target, "impact")` and camera trauma
 * (`KIT_DEFAULTS.impactTrauma`). `hitStopMs` 0 turns both off.
 *
 * @module
 */

import { defineSystem, type Entity, type World } from "@toyart/core";
import { squash } from "@toyart/animation";
import { selectUsedCamera } from "@toyart/render";
import { KIT_DEFAULTS } from "../kit_options.ts";
import { isOnline } from "../kit_simulates_here.ts";
import { combatStateOf } from "./combat_state.ts";

/** The reason of the hit-stop Tick hold (`time.holds`). */
export const HIT_STOP_HOLD = "kit.hitStop";

/** Requests the hit-stop for a hit on `target` (Tick phases). */
export function requestHitStop(world: World, target: Entity): void {
  const state = combatStateOf(world);
  if (state.hitStopMs <= 0) return;
  if (isOnline(world)) {
    impactFeedback(world, target);
    return;
  }
  if (state.hitStopRelease !== null) return; // at most one hold at a time
  state.hitStopRelease = world.resource("time").hold(HIT_STOP_HOLD);
  state.hitStopLeftMs = state.hitStopMs;
}

/** Online: squash the target and shake the Used Camera. */
function impactFeedback(world: World, target: Entity): void {
  if (world.registry.component("squash") !== undefined) squash(world, target, "impact");
  if (world.registry.component("camera") === undefined) return;
  const used = selectUsedCamera(world.query({ with: ["camera"] }).entities);
  if (used !== undefined) {
    used.camera.trauma = Math.min(1, used.camera.trauma + KIT_DEFAULTS.impactTrauma);
  }
}

/** System `kitCombat.hitStop` (preRender): releases the hold after `hitStopMs` of real time. */
export const hitStopSystem = defineSystem({
  phase: "preRender",
  doc: "Releases the kit.hitStop Tick hold once hitStopMs of real time passed.",
  run(world, ctx) {
    const state = combatStateOf(world);
    if (state.hitStopRelease === null) return;
    state.hitStopLeftMs -= ctx.time.realDelta * 1000;
    if (state.hitStopLeftMs > 0) return;
    const release = state.hitStopRelease;
    state.hitStopRelease = null;
    release();
  },
});
