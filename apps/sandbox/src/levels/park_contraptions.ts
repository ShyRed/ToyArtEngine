/**
 * The jointed contraptions of the third-person park (M02 contract §11.1, PHY-15): a pendulum of
 * four links on spherical joints, a seesaw on a revolute joint and a revolving door on a motorized
 * revolute joint. Spawned from the Level's `setup`, because each joint names another Entity.
 *
 * @module
 */

import type { Entity, EntityId, Vec3, World } from "@toyart/engine";

/** World anchor of the pendulum and the length of one link. */
const PENDULUM_ANCHOR: Vec3 = { x: -12, y: 6, z: -6 };
const LINK_LENGTH = 0.6;
/** The chain starts 30° off vertical, so it swings from the first Tick. */
const START_ANGLE = Math.PI / 6;

/** A pendulum of four spheres; link 0 hangs from the world, each other link from the one above. */
function spawnPendulum(world: World): void {
  const direction = { x: Math.sin(START_ANGLE), y: -Math.cos(START_ANGLE), z: 0 };
  const along = (meters: number): Vec3 => ({
    x: direction.x * meters,
    y: direction.y * meters,
    z: 0,
  });
  world.spawn({
    name: { value: "pendulumPost" },
    transform: {
      position: { x: PENDULUM_ANCHOR.x, y: PENDULUM_ANCHOR.y / 2, z: PENDULUM_ANCHOR.z - 0.6 },
    },
    mesh: {
      shape: "cylinder",
      size: { x: 0.2, y: PENDULUM_ANCHOR.y, z: 0.2 },
      color: "warm-gray",
      family: "wood",
    },
    collider: { shape: { kind: "cylinder", height: PENDULUM_ANCHOR.y, radius: 0.1 } },
  });
  let previous: EntityId | null = null;
  for (let i = 0; i < 4; i++) {
    // Link i hangs (i + 1) link lengths from the anchor; each joint sits on the segment between centers.
    const offset = along(LINK_LENGTH * (i + 1));
    const reach = previous === null ? LINK_LENGTH : LINK_LENGTH / 2;
    const toJoint = along(-reach);
    const link: Entity = world.spawn({
      name: { value: `pendulumLink${i + 1}` },
      transform: {
        position: {
          x: PENDULUM_ANCHOR.x + offset.x,
          y: PENDULUM_ANCHOR.y + offset.y,
          z: PENDULUM_ANCHOR.z,
        },
      },
      mesh: {
        shape: "sphere",
        size: { x: 0.5, y: 0.5, z: 0.5 },
        color: i === 3 ? "tomato" : "sunflower",
      },
      rigidBody: { canSleep: false },
      collider: { shape: { kind: "sphere", radius: 0.25 }, layer: "prop" },
      joint: {
        kind: "spherical",
        other: previous,
        anchor: toJoint,
        otherAnchor: previous === null ? { ...PENDULUM_ANCHOR } : along(LINK_LENGTH / 2),
      },
    });
    previous = link.id;
  }
}

/** A 4 m board on a revolute joint about Z (±15°) over a pivot block. */
function spawnSeesaw(world: World): void {
  const pivot = { x: 6, y: 0.9, z: 6 };
  world.spawn({
    name: { value: "seesawPivot" },
    transform: { position: { x: pivot.x, y: 0.4, z: pivot.z } },
    mesh: {
      shape: "roundedBox",
      size: { x: 0.4, y: 0.8, z: 0.8 },
      color: "cliff-stone",
      family: "clay",
    },
    collider: { shape: { kind: "box", size: { x: 0.4, y: 0.8, z: 0.8 } } },
  });
  world.spawn({
    name: { value: "seesaw" },
    transform: { position: { ...pivot } },
    mesh: { shape: "roundedBox", size: { x: 4, y: 0.15, z: 1 }, color: "sky-blue", family: "wood" },
    rigidBody: {},
    collider: { shape: { kind: "box", size: { x: 4, y: 0.15, z: 1 } }, layer: "prop" },
    joint: {
      kind: "revolute",
      other: null,
      anchor: { x: 0, y: 0, z: 0 },
      otherAnchor: { ...pivot },
      axis: { x: 0, y: 0, z: 1 },
      limits: { enabled: true, min: -15, max: 15 },
    },
  });
}

/** A revolving door: a panel turning about its center at 30°/s, driven by a velocity motor. */
function spawnRevolvingDoor(world: World): void {
  const hinge = { x: -16, y: 1.05, z: 4 };
  world.spawn({
    name: { value: "doorPost" },
    transform: { position: { x: hinge.x, y: 1.1, z: hinge.z } },
    mesh: {
      shape: "cylinder",
      size: { x: 0.25, y: 2.2, z: 0.25 },
      color: "dark-wood",
      family: "wood",
    },
  });
  world.spawn({
    name: { value: "door" },
    transform: { position: { ...hinge } },
    mesh: {
      shape: "roundedBox",
      size: { x: 2.4, y: 2, z: 0.15 },
      color: "lavender",
      family: "wood",
    },
    rigidBody: { canSleep: false },
    collider: { shape: { kind: "box", size: { x: 2.4, y: 2, z: 0.15 } }, layer: "prop" },
    joint: {
      kind: "revolute",
      other: null,
      anchor: { x: 0, y: 0, z: 0 },
      otherAnchor: { ...hinge },
      axis: { x: 0, y: 1, z: 0 },
      motor: { mode: "velocity", velocity: 30, maxForce: 1000 },
    },
  });
}

/** Spawns the pendulum, the seesaw and the revolving door. */
export function parkContraptions(world: World): void {
  spawnPendulum(world);
  spawnSeesaw(world);
  spawnRevolvingDoor(world);
}
