/**
 * The sandbox's Systems: move, bump, squashOnBump and hop (§12.2 of the M01 contract).
 *
 * @module
 */

import { cancelTweens, clamp, defineSystem, quat, tween, wrapAngle } from "@toyart/engine";
import { BOARD_LIMIT_X, BOARD_LIMIT_Z } from "./board.ts";

/** Distance at which the Player touches a prop, in meters. */
const BUMP_RANGE = 1.2;

/** Moves and turns every Mover from the `move` Axis (up / W = away from the camera = -Z). */
export const move = defineSystem({
  doc: "Moves and turns every Mover from the move Axis.",
  queries: { movers: { with: ["transform", "mover"] } },
  run(world, { queries, dt }) {
    const dir = world.resource("input").axis("move"); // Readonly<Vec2>, reused: no allocation
    if (dir.x === 0 && dir.y === 0) return;
    const targetYaw = Math.atan2(-dir.x, dir.y); // yaw 0 faces -Z
    for (const e of queries.movers) {
      const p = e.transform.position;
      p.x = clamp(p.x + dir.x * e.mover.speed * dt, -BOARD_LIMIT_X, BOARD_LIMIT_X);
      p.z = clamp(p.z - dir.y * e.mover.speed * dt, -BOARD_LIMIT_Z, BOARD_LIMIT_Z);
      const yaw = quat.yawOf(e.transform.rotation);
      const turn = Math.min(1, e.mover.turnRate * dt);
      quat.fromYaw(e.transform.rotation, yaw + wrapAngle(targetYaw - yaw) * turn);
    }
  },
});

/** Emits propBumped when the Player starts touching a prop. */
export const bump = defineSystem({
  doc: "Emits propBumped when the Player starts touching a prop.",
  after: ["move"],
  queries: {
    players: { with: ["transform", "player", "mover"] },
    props: { with: ["transform", "prop"] },
  },
  run(world, { queries, events }) {
    const player = queries.players.single();
    if (!player) return;
    // The speed `move` drives the Player at this Tick: move Axis length × top speed.
    const dir = world.resource("input").axis("move");
    const speed = Math.hypot(dir.x, dir.y) * player.mover.speed;
    const props = queries.props.entities; // index loop: allocation-free
    for (let i = 0; i < props.length; i++) {
      const prop = props[i];
      const dx = prop.transform.position.x - player.transform.position.x;
      const dz = prop.transform.position.z - player.transform.position.z;
      const near = dx * dx + dz * dz < BUMP_RANGE * BUMP_RANGE;
      if (near && !prop.prop.touching) events.emit("propBumped", { prop: prop.id, speed });
      prop.prop.touching = near;
    }
  },
});

/** Squashes bumped props (reads events, starts tweens). */
export const squashOnBump = defineSystem({
  doc: "Squashes a prop when the Player bumps it.",
  phase: "postTick",
  reads: ["propBumped"],
  before: ["animation.tweens"],
  run(world, { events }) {
    for (const bumped of events.read("propBumped")) {
      const prop = bumped.prop === null ? undefined : world.get(bumped.prop);
      if (prop) {
        tween(world, prop, "mesh.offset.scale.y", {
          from: 0.7,
          to: 1,
          duration: 0.35,
          ease: "easeOutBack",
        });
      }
    }
  },
});

/**
 * A small hop on `jump` (visual only in M01; the Character Controller arrives in M02).
 *
 * Pressing jump again mid-hop restarts the hop: the running one is cancelled and the new one starts
 * from the ground (`from: 0`). Without both, the later tween on the same path wins and its yoyo
 * would end at the mid-air height it captured, leaving the toy floating.
 */
export const hop = defineSystem({
  doc: "A small visual hop on the jump Action.",
  queries: { players: { with: ["player", "mesh"] } },
  run(world, { queries }) {
    if (!world.resource("input").pressed("jump")) return;
    for (const toy of queries.players) {
      cancelTweens(world, toy, { tag: "hop" });
      tween(world, toy, "mesh.offset.position.y", {
        from: 0,
        to: 0.6,
        duration: 0.18,
        ease: "easeOutQuad",
        yoyo: true,
        repeat: 1,
        tag: "hop",
      });
    }
  },
});
