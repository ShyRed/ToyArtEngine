/**
 * Level "thirdpersonPark" (M02 contract §11.1): a 60 m × 60 m park in the `full3d` Perspective for
 * the third-person Character Controller (with one air jump) under the `follow` rig with look input.
 *
 * - grass field, hills (a 32 × 32 heightfield), trees (cylinder + sphere compound colliders);
 * - an arched bridge (trimesh) over a stream;
 * - a pendulum (four links on spherical joints), a seesaw (revolute), a revolving door (motorized
 *   revolute joint);
 * - a disc spinning 45°/s about Y (the rotating-platform ride, PHY-13);
 * - a 45° slide up to a tower, a small staircase of 0.3 m steps, a pond trigger, gears, the goal.
 *
 * {@link PARK} names the coordinates the scripted recording and the tests use.
 *
 * @module
 */

import { defineLevel, type LevelDefinition, type SpawnData, type Vec3 } from "@toyart/engine";
import { block, gear, goalFlag, movingPlatform, ramp, triggerZone } from "./block_kit.ts";
import { parkContraptions } from "./park_contraptions.ts";

/** Key coordinates of the park (World Positions, meters). */
export const PARK = {
  half: 30,
  start: { x: 0, y: 0.5, z: 20 },
  disc: { x: 8, y: 0.3, z: -2 },
  discRadius: 2,
  discTop: 0.5,
  /** The tower the slide leads up to (top at towerTop), the slide's foot and its rise direction (-Z). */
  tower: { x: -4, z: -14 },
  towerTop: 2,
  slideFootZ: -10.75,
  hill: { x: -20, z: -20 },
  hillRadius: 8,
  hillHeight: 2.5,
  bridge: { x: 8, z: -12 },
  pond: { x: 16, z: -14 },
  stairs: { x: 18, z: 12 },
  goal: { x: -2, y: 0, z: 16 },
} as const;

/** Heightfield resolution of the hill. */
const HILL_CELLS = 32;

/** A cosine bump: 1 at the center, 0 at `radius` and beyond (fractions; the collider scales by size.y). */
function hillHeights(): number[] {
  const heights: number[] = [];
  const extent = 2 * PARK.hillRadius;
  for (let row = 0; row < HILL_CELLS; row++) {
    for (let column = 0; column < HILL_CELLS; column++) {
      const z = (row / (HILL_CELLS - 1) - 0.5) * extent;
      const x = (column / (HILL_CELLS - 1) - 0.5) * extent;
      const r = Math.hypot(x, z);
      heights.push(
        r >= PARK.hillRadius ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * r) / PARK.hillRadius),
      );
    }
  }
  return heights;
}

function tree(x: number, z: number): SpawnData[] {
  return [
    {
      transform: { position: { x, y: 0, z } },
      mesh: {
        shape: "cylinder",
        size: { x: 0.5, y: 2, z: 0.5 },
        color: "dark-wood",
        family: "wood",
        offset: { position: { x: 0, y: 1, z: 0 }, rotationDeg: { x: 0, y: 0, z: 0 } },
      },
      collider: {
        shape: {
          kind: "compound",
          parts: [
            {
              shape: { kind: "cylinder", height: 2, radius: 0.25 },
              position: { x: 0, y: 1, z: 0 },
              rotationDeg: { x: 0, y: 0, z: 0 },
            },
            {
              shape: { kind: "sphere", radius: 1.2 },
              position: { x: 0, y: 2.8, z: 0 },
              rotationDeg: { x: 0, y: 0, z: 0 },
            },
          ],
        },
      },
    },
    {
      transform: { position: { x, y: 2.8, z } },
      mesh: { shape: "sphere", size: { x: 2.4, y: 2.4, z: 2.4 }, color: "canopy", family: "felt" },
    },
  ];
}

/** Arched bridge deck as a trimesh (local space), plus visual planks and the stream under it. */
function bridge(): SpawnData[] {
  const segments = 16;
  const span = 8;
  const height = 1.2;
  const halfWidth = 1.25;
  const vertices: Vec3[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const x = -span / 2 + (span * i) / segments;
    const y = height * Math.sin((Math.PI * i) / segments);
    vertices.push({ x, y, z: -halfWidth }, { x, y, z: halfWidth });
    if (i > 0) {
      const a = 2 * (i - 1);
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const planks: SpawnData[] = [];
  for (let i = 0; i < segments; i++) {
    const x0 = -span / 2 + (span * i) / segments;
    const x1 = x0 + span / segments;
    const y0 = height * Math.sin((Math.PI * i) / segments);
    const y1 = height * Math.sin((Math.PI * (i + 1)) / segments);
    const angle = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
    planks.push({
      transform: {
        position: { x: PARK.bridge.x + (x0 + x1) / 2, y: (y0 + y1) / 2 - 0.05, z: PARK.bridge.z },
      },
      mesh: {
        shape: "box",
        size: { x: Math.hypot(x1 - x0, y1 - y0) + 0.02, y: 0.1, z: 2 * halfWidth },
        color: i % 2 === 0 ? "wood" : "light-wood",
        family: "wood",
        offset: { rotationDeg: { x: 0, y: 0, z: angle } },
      },
    });
  }
  return [
    {
      name: { value: "bridge" },
      transform: { position: { x: PARK.bridge.x, y: 0, z: PARK.bridge.z } },
      collider: { shape: { kind: "trimesh", vertices, indices } },
    },
    ...planks,
    {
      name: { value: "stream" },
      transform: { position: { x: PARK.bridge.x, y: 0.01, z: PARK.bridge.z } },
      mesh: { shape: "box", size: { x: 4, y: 0.02, z: 14 }, color: "water", family: "gelWater" },
    },
  ];
}

/** Ground, hill, trees, slide, stairs, pond. */
function terrain(): SpawnData[] {
  const p = PARK;
  const stair = (k: number): SpawnData =>
    block(
      { x: p.stairs.x, y: 0.15 * k, z: p.stairs.z - 0.6 * k + 0.3 },
      { x: 2, y: 0.3 * k, z: 0.6 },
      { name: `stair${k}`, color: "cliff-stone", family: "clay" },
    );
  return [
    block({ x: 0, y: -0.5, z: 0 }, { x: 2 * p.half, y: 1, z: 2 * p.half }, {
      name: "ground",
      color: "felt-grass",
      family: "felt",
    }),
    {
      name: { value: "hill" },
      transform: { position: { x: p.hill.x, y: 0, z: p.hill.z } },
      mesh: {
        shape: "sphere",
        size: { x: 1.6 * p.hillRadius, y: 2 * p.hillHeight, z: 1.6 * p.hillRadius },
        color: "felt-grass-light",
        family: "felt",
      },
      collider: {
        shape: {
          kind: "heightfield",
          rows: HILL_CELLS,
          columns: HILL_CELLS,
          heights: hillHeights(),
          size: { x: 2 * p.hillRadius, y: p.hillHeight, z: 2 * p.hillRadius },
        },
      },
    },
    ...tree(16, 14),
    ...tree(20, 4),
    ...tree(-14, 18),
    ...bridge(),
    block({ x: p.tower.x, y: p.towerTop / 2, z: p.tower.z }, { x: 2.5, y: p.towerTop, z: 2.5 }, {
      name: "tower",
      color: "clay-red",
      family: "clay",
    }),
    ramp({ x: p.tower.x, y: 0, z: p.slideFootZ }, {
      angleDeg: 45,
      rise: p.towerTop,
      width: 1.5,
      towardYawDeg: 90,
      name: "slide",
      color: "sunflower",
      family: "glossyPlastic",
    }),
    stair(1),
    stair(2),
    stair(3),
    stair(4),
    block({ x: p.stairs.x, y: 0.6, z: p.stairs.z - 3 }, { x: 2, y: 1.2, z: 1.2 }, {
      name: "stairLanding",
      color: "cliff-stone",
      family: "clay",
    }),
    triggerZone("pond", { x: p.pond.x, y: 0.5, z: p.pond.z }, { x: 5, y: 1, z: 5 }, {
      pond: {},
      mesh: {
        shape: "cylinder",
        size: { x: 5, y: 0.04, z: 5 },
        color: "water",
        family: "gelWater",
      },
    }),
  ];
}

/** Level "thirdpersonPark" (full3d): hills, trees, a bridge, joints, a spinning disc, a slide. */
export function thirdpersonPark(): LevelDefinition {
  const p = PARK;
  return defineLevel({
    name: "thirdpersonPark",
    doc:
      "Third-person park: hills, trees, a bridge, a pendulum, a seesaw, a revolving door, a spinning disc, a slide.",
    perspective: "full3d",
    entities: [
      ...terrain(),
      movingPlatform({
        name: "disc",
        shape: "cylinder",
        size: { x: 2 * p.discRadius, y: 0.4, z: 2 * p.discRadius },
        position: { ...p.disc },
        points: [],
        spinDegPerS: { x: 0, y: 45, z: 0 },
        color: "bubblegum",
      }),
      gear("parkGear1", { x: p.hill.x, y: p.hillHeight + 0.6, z: p.hill.z }),
      gear("parkGear2", { x: p.tower.x, y: p.towerTop + 0.6, z: p.tower.z }),
      gear("parkGear3", { x: p.bridge.x, y: 1.8, z: p.bridge.z }),
      gear("parkGear4", { x: p.stairs.x, y: 1.8, z: p.stairs.z - 3 }),
      gear("parkGear5", { x: p.disc.x, y: p.discTop + 0.6, z: p.disc.z }),
      ...goalFlag(p.goal),
    ],
    setup(world) {
      const player = world.spawn({
        name: { value: "player" },
        transform: { position: { ...p.start } },
        mesh: {
          shape: "capsule",
          size: { x: 0.6, y: 1, z: 0.6 },
          color: "hero-primary",
          family: "vinyl",
        },
        characterController: { movement: { mode: "thirdPerson", jump: { airJumps: 1 } } },
        playerInput: {},
        // Visual Components only (M03 §13.2): outside the State Hash, so the M02 recordings stay valid.
        squash: {},
        lean: {},
        readability: { role: "player" },
        respawn: { position: { ...p.start } },
      });
      world.spawn({
        name: { value: "camera" },
        camera: { follow: player.id, rig: "follow", lookInput: true },
      });
      parkContraptions(world);
    },
  });
}
