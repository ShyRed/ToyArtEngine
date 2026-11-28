/**
 * System `demo.mousePatrol` (M04 §14.7): steers every wind-up mouse between the two ends of its
 * patrol.
 *
 * The mouse is driven like any Character Controller: the System writes `characterIntent.move` (a
 * stick-like vector in world axes: `moveYawDeg` 0 means `move.x` is +X and `move.y` is −Z) and
 * physics does the rest, so the mouse accelerates, turns to face where it rolls and falls off an
 * edge like the Player. Gameplay reads no visual Component here.
 *
 * @module
 */

import { defineSystem } from "@toyart/engine";
import { ticksFor } from "../ticks.ts";
import "./windup_mouse.ts";

/** Distance (XZ, m) at which the mouse counts as arrived at an end. */
export const MOUSE_ARRIVE_DISTANCE = 0.15;

/**
 * tick, before `physics.sync`: for every mouse
 *
 * 1. while its pause runs (`pauseEndTick` not reached), stand still;
 * 2. else roll toward `to` (or back toward `from` while `returning`) at `speed` (as a
 *    fraction of the controller's `ground.maxSpeed`);
 * 3. on arrival (closer than 0.15 m in XZ), stand still for `pauseS`, then head for the other end.
 */
export const mousePatrol = defineSystem({
  doc: "Steers every wind-up mouse between windupMouse.from and .to, pausing at each end.",
  phase: "tick",
  before: ["physics.sync"],
  queries: {
    mice: { with: ["windupMouse", "characterController", "characterIntent", "transform"] },
  },
  run(_world, { queries, time }) {
    const mice = queries.mice.entities; // index loop: allocation-free
    for (let i = 0; i < mice.length; i++) {
      const { windupMouse: mouse, characterController, characterIntent, transform } = mice[i];
      const move = characterIntent.move;
      move.x = 0;
      move.y = 0;
      characterIntent.moveYawDeg = 0;
      if (time.tick < mouse.pauseEndTick) continue;

      const target = mouse.returning ? mouse.from : mouse.to;
      const dx = target.x - transform.position.x;
      const dz = target.z - transform.position.z;
      const distance = Math.hypot(dx, dz);
      if (distance < MOUSE_ARRIVE_DISTANCE) {
        mouse.returning = !mouse.returning;
        mouse.pauseEndTick = time.tick + ticksFor(mouse.pauseS, time.fixedDelta);
        continue;
      }
      const maxSpeed = characterController.movement.ground.maxSpeed;
      const stick = maxSpeed > 0 ? Math.min(1, mouse.speed / maxSpeed) : 0;
      move.x = (dx / distance) * stick;
      move.y = (-dz / distance) * stick;
    }
  },
});
