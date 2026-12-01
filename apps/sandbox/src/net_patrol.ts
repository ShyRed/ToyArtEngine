/**
 * The sandbox's patrol bot (M10 contract §14.2): `netPatrol` moves a kinematic Entity around a
 * circle, and the System `sandboxMultiplayer.netPatrol` drives it. The bot of `level.net-yard`
 * (`prefab.net-bot`) is a delegated networked Entity: in a Room exactly one client (its Delegate,
 * the lowest round-trip time) simulates it and the others show its replicated pose, so the System
 * skips Entities with `netRemote`. Offline every client simulates its own bot.
 *
 * The angle lives in the Component, so the pose is part of the World state (State Hash, saves) and
 * a new Delegate continues where the last one stopped.
 *
 * @module
 */

import { type ComponentData, defineComponent, defineSystem, field } from "@toyart/engine";

/** "netPatrol": circles `center` at `radius`, `angularSpeed` radians per second. */
export const NetPatrol = defineComponent("netPatrol", {
  doc:
    "A patrol around a circle: the System netPatrol moves the Entity's transform (kinematic body) unless it is a Remote Copy (netRemote).",
  fields: {
    center: field.vec3({ unit: "m", doc: "The circle's center (World Position)." }),
    radius: field.number({ default: 1.5, min: 0, max: 50, unit: "m", doc: "The circle's radius." }),
    angularSpeed: field.number({
      default: 0.8,
      min: -10,
      max: 10,
      doc: "Radians per second; negative circles clockwise.",
    }),
    angle: field.number({ doc: "The current angle in radians (advanced by the System)." }),
  },
});

declare module "@toyart/engine" {
  interface ComponentTypes {
    netPatrol: ComponentData<typeof NetPatrol>;
  }
}

/** Moves every patrolling Entity this client simulates (not a Remote Copy) one Tick along its circle. */
export const netPatrol = defineSystem({
  doc:
    "Moves netPatrol Entities along their circle; Remote Copies (netRemote) are left to replication.",
  // netRemote is registered only with the net Plugin (realtime Games), so it is checked per Entity.
  queries: { bots: { with: ["transform", "netPatrol"] } },
  run(_world, { queries, dt }) {
    const bots = queries.bots.entities; // index loop: allocation-free
    for (let i = 0; i < bots.length; i++) {
      const bot = bots[i];
      if (bot.netRemote !== undefined) continue;
      const patrol = bot.netPatrol;
      patrol.angle = (patrol.angle + patrol.angularSpeed * dt) % (Math.PI * 2);
      const position = bot.transform.position;
      position.x = patrol.center.x + Math.cos(patrol.angle) * patrol.radius;
      position.y = patrol.center.y;
      position.z = patrol.center.z + Math.sin(patrol.angle) * patrol.radius;
    }
  },
});
