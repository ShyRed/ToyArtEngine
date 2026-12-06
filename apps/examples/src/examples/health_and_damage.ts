/**
 * Example "health-and-damage" (GPK-05): `health` plus `applyDamage`.
 *
 * - The training dummy has 3 hit points. Each `interact` next to it hits it for 1
 *   ({@link hitDummy}); after each hit it is invulnerable for `invulnerableS`, and at 0 it emits
 *   `died` and is despawned after `defeatDelayS` with a burst of stars.
 * - The thorn bush hurts the Player Character for 1 and knocks it back ({@link thornsHurt}). The
 *   Character has a `respawner`, so dying here brings it back instead of despawning it.
 *
 * Offline every hit also holds Ticks for 60 ms of real time (hit-stop); online, where a Room cannot
 * pause, the hit squashes the target and shakes the camera instead. `applyDamage` sends the hit to
 * the target's Owner when another client simulates it.
 *
 * @module
 */

import { defineLevel, definePlugin, defineSystem, type EntityId, type World } from "@toyart/engine";
import { applyDamage } from "@toyart/engine/kit";
import { defineExample } from "../define_example.ts";
import { block, ground, spawnPlayer } from "../example_scene.ts";

/** Knockback speed of the thorns (m/s). */
export const THORN_KNOCKBACK_MPS = 6;

/** `interact` on the dummy hits it (the kit's interactable reports the press). */
const hitDummy = defineSystem({
  doc: "Interacting with the training dummy damages it by 1.",
  phase: "postTick",
  after: ["kitInteraction.focus"],
  reads: ["interacted"],
  run(world, { events }) {
    for (const used of events.read("interacted")) {
      if (used.entity === null || world.get(used.entity)?.name?.value !== "dummy") continue;
      applyDamage(world, used.entity, { amount: 1, kind: "hit", source: used.actor });
    }
  },
});

/** The thorn bush hurts whoever enters it and pushes them away from its centre. */
const thornsHurt = defineSystem({
  doc: "A Character entering the thorn bush takes 1 damage and is knocked back.",
  phase: "postTick",
  after: ["physicsWriteback"],
  reads: ["triggerEntered"],
  run(world, { events }) {
    for (const hit of events.read("triggerEntered")) {
      if (hit.trigger === null || hit.other === null) continue;
      const bush = world.get(hit.trigger);
      if (bush?.name?.value !== "thorns") continue;
      applyDamage(world, hit.other, {
        amount: 1,
        kind: "thorns",
        source: hit.trigger,
        knockback: awayFrom(world, hit.trigger, hit.other),
      });
    }
  },
});

/** A horizontal velocity of {@link THORN_KNOCKBACK_MPS} from `from` toward `to`. */
function awayFrom(world: World, from: EntityId, to: EntityId) {
  const a = world.get(from)!.transform!.position;
  const b = world.get(to)?.transform?.position ?? a;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const length = Math.hypot(dx, dz) || 1;
  return { x: (dx / length) * THORN_KNOCKBACK_MPS, y: 2, z: (dz / length) * THORN_KNOCKBACK_MPS };
}

/** The example: a dummy to hit and a thorn bush that hurts. */
export const healthAndDamageExample = defineExample({
  name: "health-and-damage",
  titleKey: "examples.health-and-damage",
  doc: "Hit the training dummy with interact until it falls; walk into the thorns to get hurt.",
  plugins: [
    definePlugin({
      name: "healthAndDamageExample",
      doc: "Health example: hitting the dummy and the thorn bush.",
      systems: { hitDummy, thorns: thornsHurt },
    }),
  ],
  level: defineLevel({
    name: "healthAndDamage",
    perspective: "topDown",
    entities: [
      ground(16, 12),
      {
        name: { value: "dummy" },
        transform: { position: { x: -3, y: 0.75, z: 0 } },
        mesh: { shape: "capsule", size: { x: 0.7, y: 1.5, z: 0.7 }, color: "light-wood" },
        collider: { shape: { kind: "capsule", radius: 0.35, height: 1.5 } },
        squash: {},
        interactable: { rangeM: 1.8, offset: { x: 0, y: 1.2, z: 0 } },
        health: { max: 3, invulnerableS: 0.3, defeatDelayS: 0.4 },
      },
      block("thornPot", { x: 3, y: 0.2, z: 0 }, { x: 1.6, y: 0.4, z: 1.6 }, "dark-wood"),
      {
        name: { value: "thorns" },
        transform: { position: { x: 3, y: 0.8, z: 0 } },
        mesh: { shape: "sphere", size: { x: 1.4, y: 1, z: 1.4 }, color: "hazard", family: "felt" },
        collider: {
          shape: { kind: "box", size: { x: 1.8, y: 1.6, z: 1.8 } },
          sensor: true,
          layer: "trigger",
        },
      },
    ],
    setup(world) {
      spawnPlayer(world, {
        position: { x: 0, y: 0.5, z: 3 },
        extra: { health: { max: 5, current: 5 }, respawner: {} },
      });
    },
  }),
});
