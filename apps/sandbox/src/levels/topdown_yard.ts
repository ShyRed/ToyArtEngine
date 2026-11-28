/**
 * Level "topdownYard" (M02 contract §11.1): a 40 m × 30 m top-down yard for the top-down Character
 * Controller (dash on, jump off) under the three-quarter camera (`rig: "auto"`).
 *
 * - perimeter walls and an L-shaped wall to slide along (PHY-11 wall sliding);
 * - two dash lanes: straight 12 m corridors with gate triggers at both ends (PHY-11 dash);
 * - 15° and 30° ramps up onto a deck (PHY-09);
 * - a pushable crate pile (PHY-02) and a swinging gate on a revolute joint limited to ±90° (PHY-15);
 * - gears and the goal flag.
 *
 * With the camera yaw 0, the `move` Axis maps x to +X and y to -Z ("up" on screen).
 * {@link YARD} names the coordinates the scripted recording and the tests use.
 *
 * @module
 */

import { defineLevel, type LevelDefinition, type SpawnData } from "@toyart/engine";
import { block, gear, goalFlag, ramp, triggerZone } from "./block_kit.ts";

/** Key coordinates of the yard (World Positions, meters). */
export const YARD = {
  /** Half extents of the walkable area. */
  halfX: 20,
  halfZ: 15,
  start: { x: 0, y: 0.5, z: 11 },
  /** Dash lanes run along X from `laneFromX` to `laneToX`, centered on these z lines. */
  laneFromX: 2,
  laneToX: 14,
  laneAZ: 3,
  laneBZ: 7,
  /** The L-wall: a long arm along X at z = lWallZ (x from lWallFromX to lWallToX), a short arm along Z at x = lWallFromX. */
  lWallZ: -6,
  lWallFromX: -14,
  lWallToX: -6,
  lWallThickness: 0.5,
  /** The deck: x from deckFromX to deckToX, z from deckFromZ to deckToZ, top at deckTop. */
  deckFromX: -19.5,
  deckToX: -13,
  deckFromZ: 6,
  deckToZ: 12,
  deckTop: 1,
  /** Ramps rise toward -X onto the deck, centered on these z lines. */
  ramp15Z: 7.5,
  ramp30Z: 10.5,
  goal: { x: 4, y: 0, z: 13 },
} as const;

const WALL_HEIGHT = 1.5;

function wall(
  name: string,
  center: { x: number; z: number },
  sizeX: number,
  sizeZ: number,
): SpawnData {
  return block(
    { x: center.x, y: WALL_HEIGHT / 2, z: center.z },
    { x: sizeX, y: WALL_HEIGHT, z: sizeZ },
    { name, color: "light-wood" },
  );
}

/** Ground, perimeter, L-wall and dash lanes. */
function walls(): SpawnData[] {
  const y = YARD;
  const laneLength = y.laneToX - y.laneFromX;
  const laneMiddle = (y.laneFromX + y.laneToX) / 2;
  const lane = (name: string, z: number): SpawnData[] => [
    wall(`${name}North`, { x: laneMiddle, z: z - 1.2 }, laneLength, 0.4),
    wall(`${name}South`, { x: laneMiddle, z: z + 1.2 }, laneLength, 0.4),
    triggerZone(
      `${name}GateWest`,
      { x: y.laneFromX + 0.25, y: 0.75, z },
      { x: 0.5, y: 1.5, z: 2 },
      {
        mesh: {
          shape: "box",
          size: { x: 0.5, y: 0.02, z: 2 },
          color: "sunflower",
          family: "paper",
        },
      },
    ),
    triggerZone(`${name}GateEast`, { x: y.laneToX - 0.25, y: 0.75, z }, { x: 0.5, y: 1.5, z: 2 }, {
      mesh: { shape: "box", size: { x: 0.5, y: 0.02, z: 2 }, color: "sunflower", family: "paper" },
    }),
  ];
  const t = y.lWallThickness;
  return [
    block({ x: 0, y: -0.5, z: 0 }, { x: 2 * y.halfX, y: 1, z: 2 * y.halfZ }, {
      name: "ground",
      color: "felt-grass",
      family: "felt",
    }),
    wall("wallNorth", { x: 0, z: -y.halfZ - 0.25 }, 2 * y.halfX + 1, 0.5),
    wall("wallSouth", { x: 0, z: y.halfZ + 0.25 }, 2 * y.halfX + 1, 0.5),
    wall("wallWest", { x: -y.halfX - 0.25, z: 0 }, 0.5, 2 * y.halfZ),
    wall("wallEast", { x: y.halfX + 0.25, z: 0 }, 0.5, 2 * y.halfZ),
    wall(
      "lWallLong",
      { x: (y.lWallFromX + y.lWallToX) / 2, z: y.lWallZ },
      y.lWallToX - y.lWallFromX,
      t,
    ),
    wall("lWallShort", { x: y.lWallFromX, z: y.lWallZ + 4 + t / 2 }, t, 8),
    ...lane("laneA", y.laneAZ),
    ...lane("laneB", y.laneBZ),
  ];
}

/** The deck and its two ramps. */
function deck(): SpawnData[] {
  const y = YARD;
  const rampFoot = (angleDeg: number) =>
    y.deckToX + y.deckTop / Math.tan((angleDeg * Math.PI) / 180);
  return [
    block(
      { x: (y.deckFromX + y.deckToX) / 2, y: y.deckTop / 2, z: (y.deckFromZ + y.deckToZ) / 2 },
      { x: y.deckToX - y.deckFromX, y: y.deckTop, z: y.deckToZ - y.deckFromZ },
      { name: "deck", color: "wood" },
    ),
    ramp({ x: rampFoot(15), y: 0, z: y.ramp15Z }, {
      angleDeg: 15,
      rise: y.deckTop,
      width: 2.5,
      towardYawDeg: 180,
      name: "ramp15",
    }),
    ramp({ x: rampFoot(30), y: 0, z: y.ramp30Z }, {
      angleDeg: 30,
      rise: y.deckTop,
      width: 2.5,
      towardYawDeg: 180,
      name: "ramp30",
    }),
  ];
}

/** A dynamic 1 m crate (layer prop), created asleep. */
function crate(x: number, y: number, z: number): SpawnData {
  return {
    transform: { position: { x, y, z } },
    mesh: {
      shape: "roundedBox",
      size: { x: 1, y: 1, z: 1 },
      cornerRadius: 0.08,
      color: "wood",
      family: "wood",
    },
    rigidBody: { startAsleep: true },
    collider: { shape: { kind: "box", size: { x: 1, y: 1, z: 1 } }, layer: "prop" },
  };
}

/** Crate pile, gears, goal. */
function props(): SpawnData[] {
  return [
    crate(9, 0.502, -9),
    crate(10.05, 0.502, -9),
    crate(9, 0.502, -10.05),
    crate(10.05, 0.502, -10.05),
    crate(9.5, 1.506, -9.5),
    gear("yardGear1", { x: 8, y: 0.6, z: YARD.laneBZ }),
    gear("yardGear2", { x: -10, y: 0.6, z: -5.2 }),
    gear("yardGear3", { x: -16, y: YARD.deckTop + 0.6, z: 9 }),
    gear("yardGear4", { x: 8, y: 0.6, z: YARD.laneAZ }),
    ...goalFlag(YARD.goal),
  ];
}

/** Level "topdownYard" (topDown): walls to slide along, dash lanes, ramps, crates and a gate. */
export function topdownYard(): LevelDefinition {
  return defineLevel({
    name: "topdownYard",
    doc:
      "Top-down yard: walls, an L-wall, two dash lanes with gates, ramps onto a deck, crates, a swinging gate.",
    perspective: "topDown",
    entities: [...walls(), ...deck(), ...props()],
    setup(world) {
      const player = world.spawn({
        name: { value: "player" },
        transform: { position: { ...YARD.start } },
        mesh: {
          shape: "capsule",
          size: { x: 0.6, y: 1, z: 0.6 },
          color: "hero-primary",
          family: "vinyl",
        },
        characterController: { movement: { mode: "topDown" } },
        playerInput: {},
        // Visual Components only (M03 §13.2): outside the State Hash, so the M02 recordings stay valid.
        squash: {},
        lean: {},
        readability: { role: "player" },
        respawn: { position: { ...YARD.start } },
      });
      world.spawn({ name: { value: "camera" }, camera: { follow: player.id, rig: "auto" } });
      // Swinging gate: a panel hinged to the world at its west end, ±90° about +Y.
      const hinge = { x: -4, y: 0.8, z: -10 };
      world.spawn({
        name: { value: "gatePost" },
        transform: { position: { x: hinge.x, y: 0.8, z: hinge.z } },
        mesh: {
          shape: "cylinder",
          size: { x: 0.2, y: 1.6, z: 0.2 },
          color: "dark-wood",
          family: "wood",
        },
      });
      world.spawn({
        name: { value: "gate" },
        transform: { position: { x: hinge.x + 1.15, y: hinge.y, z: hinge.z } },
        mesh: {
          shape: "roundedBox",
          size: { x: 2, y: 1.5, z: 0.15 },
          color: "tomato",
          family: "wood",
        },
        rigidBody: {},
        collider: { shape: { kind: "box", size: { x: 2, y: 1.5, z: 0.15 } }, layer: "prop" },
        joint: {
          kind: "revolute",
          other: null,
          anchor: { x: -1.15, y: 0, z: 0 },
          otherAnchor: { ...hinge },
          axis: { x: 0, y: 1, z: 0 },
          limits: { enabled: true, min: -90, max: 90 },
        },
      });
    },
  });
}
