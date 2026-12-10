/**
 * System `demo.mouseBonk` (M04 §14.7): a wind-up mouse that touches the Player bonks it, a soft
 * knockback with a hurt animation on both toys. "Every hit is a bonk": the Player loses nothing.
 *
 * @module
 */

import { applyKnockback, defineSystem, fireAnimatorTrigger } from "@toyart/engine";
import { ticksFor } from "../ticks.ts";
import "./windup_mouse.ts";

/** Reach of a bonk: distance (XZ, m) between the mouse's and the Player's capsule centers. */
export const BONK_REACH = 0.7;
/** Height difference (m) above which the Player passes over the mouse without a bonk. */
export const BONK_MAX_HEIGHT_DIFFERENCE = 0.8;
/** Knockback speed away from the mouse (m/s, horizontal). */
export const BONK_AWAY_SPEED = 5;
/** Knockback speed upward (m/s). */
export const BONK_UP_SPEED = 3;
/** The Player cannot steer this long after a bonk (s). */
export const BONK_STUN_S = 0.25;
/** A mouse bonks at most once per this many seconds. */
export const BONK_COOLDOWN_S = 1;

/**
 * tick, before `physics.sync`: for every mouse whose cooldown has passed, the first Player
 * Character (an Entity with `playerInput`) within {@link BONK_REACH} (XZ) and
 * {@link BONK_MAX_HEIGHT_DIFFERENCE} gets `applyKnockback` away at {@link BONK_AWAY_SPEED} and up at
 * {@link BONK_UP_SPEED} for {@link BONK_STUN_S}; both toys get the animator trigger `hurt` (the Toy
 * Figure graph's hurt clip and face; visual only) and the mouse turns around and waits
 * {@link BONK_COOLDOWN_S} before its next bonk.
 */
export const mouseBonk = defineSystem({
  doc: "A wind-up mouse touching the Player knocks it back (a bonk) and turns around.",
  phase: "tick",
  before: ["physics.sync"],
  queries: {
    mice: { with: ["windupMouse", "transform"] },
    players: { with: ["playerInput", "characterController", "transform"] },
  },
  run(world, { queries, time }) {
    const mice = queries.mice.entities;
    const players = queries.players.entities; // index loops: allocation-free when nobody is bonked
    for (let i = 0; i < mice.length; i++) {
      const mouse = mice[i];
      if (time.tick < mouse.windupMouse.bonkCooldownTick) continue;
      const at = mouse.transform.position;
      for (let j = 0; j < players.length; j++) {
        const player = players[j];
        const dx = player.transform.position.x - at.x;
        const dz = player.transform.position.z - at.z;
        const distance = Math.hypot(dx, dz);
        if (distance >= BONK_REACH) continue;
        if (Math.abs(player.transform.position.y - at.y) >= BONK_MAX_HEIGHT_DIFFERENCE) continue;
        // Straight on top of the mouse: push along +X, the direction every Level reads well.
        const awayX = distance > 1e-6 ? dx / distance : 1;
        const awayZ = distance > 1e-6 ? dz / distance : 0;
        applyKnockback(world, player.id, {
          x: awayX * BONK_AWAY_SPEED,
          y: BONK_UP_SPEED,
          z: awayZ * BONK_AWAY_SPEED,
        }, BONK_STUN_S);
        fireAnimatorTrigger(world, player.id, "hurt");
        fireAnimatorTrigger(world, mouse.id, "hurt");
        mouse.windupMouse.returning = !mouse.windupMouse.returning;
        mouse.windupMouse.pauseEndTick = -1;
        mouse.windupMouse.bonkCooldownTick = time.tick +
          ticksFor(BONK_COOLDOWN_S, time.fixedDelta);
        break;
      }
    }
  },
});
