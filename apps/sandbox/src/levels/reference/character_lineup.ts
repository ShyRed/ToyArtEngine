/**
 * The character lineup of the reference Levels (M03 contract §13.1): one row of five toys at fixed
 * x positions, each with its Readability Role, built from M01 shapes only:
 *
 * | x (m) | Toy    | Shapes                                                     | Role          |
 * | ----- | ------ | ---------------------------------------------------------- | ------------- |
 * | -4.5  | hero   | capsule 0.6 × 1 × 0.6 + sphere head Ø 0.45, vinyl          | `player`      |
 * | -2.25 | NPC    | rounded box `dark-wood` + head `cream`, vinyl               | `character`   |
 * | 0     | gear   | cylinder Ø 1.0 × 0.2 standing upright, facing the camera   | `collectible` |
 * | 2.25  | hazard | sphere Ø 0.9 + 8 cones, `hazard-stripe` torus rings        | `hazard`      |
 * | 4.5   | crate  | 2 m rounded box, wood                                      | `interactive` |
 *
 * The hero and the gear carry `name: "hero"` / `name: "gear"` for the pixel probes. Heads, spikes
 * and rings are child Entities (`parent`), so they follow their toy. Every toy carries feel
 * Components (checklist item 9): the gear spins and bobs, the hazard pulses.
 *
 * @module
 */

import { type EntityId, quat, type ReadabilityRole, type Vec3, type World } from "@toyart/engine";
import { bevelFor } from "./reference_shapes.ts";

/** x of each lineup toy, left to right: hero, NPC, gear, hazard, crate. */
export const LINEUP_X = { hero: -4.5, npc: -2.25, gear: 0, hazard: 2.25, crate: 4.5 } as const;

/** Lineup toy names (hero and gear are probe targets). */
export type LineupToy = keyof typeof LINEUP_X;

const HERO_BODY = { x: 0.6, y: 1, z: 0.6 };
const HEAD_DIAMETER = 0.45;
const NPC_BODY = { x: 0.7, y: 0.9, z: 0.5 };
const GEAR_DIAMETER = 1.0;
const GEAR_THICKNESS = 0.2;
/** Gap between the gear and the ground (its idle bob needs room). */
const GEAR_LIFT = 0.15;
const HAZARD_DIAMETER = 0.9;
const CRATE_SIZE = 2;
/** The head sinks this far into the body. */
const HEAD_OVERLAP = 0.05;

/** Axis-aligned bounds of one toy (World Positions), for the 64 px silhouette check. */
export interface ToyBounds {
  readonly toy: LineupToy;
  readonly min: Vec3;
  readonly max: Vec3;
}

/** The bounds of every lineup toy standing on `groundY` at depth `z`. */
export function lineupBounds(groundY: number, z: number): ToyBounds[] {
  const box = (toy: LineupToy, halfX: number, height: number, halfZ: number, lift = 0) => ({
    toy,
    min: { x: LINEUP_X[toy] - halfX, y: groundY + lift, z: z - halfZ },
    max: { x: LINEUP_X[toy] + halfX, y: groundY + lift + height, z: z + halfZ },
  });
  const spike = 0.3;
  return [
    box("hero", HERO_BODY.x / 2, HERO_BODY.y + HEAD_DIAMETER - HEAD_OVERLAP, HERO_BODY.z / 2),
    box("npc", NPC_BODY.x / 2, NPC_BODY.y + HEAD_DIAMETER - HEAD_OVERLAP, NPC_BODY.z / 2),
    box("gear", GEAR_DIAMETER / 2, GEAR_DIAMETER, GEAR_THICKNESS / 2, GEAR_LIFT),
    box(
      "hazard",
      HAZARD_DIAMETER / 2 + spike,
      HAZARD_DIAMETER + spike,
      HAZARD_DIAMETER / 2 + spike,
    ),
    box("crate", CRATE_SIZE / 2, CRATE_SIZE, CRATE_SIZE / 2),
  ];
}

/** World Position of the gear's center. */
export function gearCenter(groundY: number, z: number): Vec3 {
  return { x: LINEUP_X.gear, y: groundY + GEAR_LIFT + GEAR_DIAMETER / 2, z };
}

/** World Position of the hero's feet. */
export function heroFeet(groundY: number, z: number): Vec3 {
  return { x: LINEUP_X.hero, y: groundY, z };
}

function head(
  world: World,
  parent: EntityId,
  bodyHeight: number,
  color: string,
  role: ReadabilityRole,
) {
  world.spawn({
    transform: {},
    parent: {
      entity: parent,
      position: { x: 0, y: bodyHeight / 2 + HEAD_DIAMETER / 2 - HEAD_OVERLAP, z: 0 },
    },
    mesh: {
      shape: "sphere",
      size: { x: HEAD_DIAMETER, y: HEAD_DIAMETER, z: HEAD_DIAMETER },
      color,
      family: "vinyl",
    },
    readability: { role },
  });
}

/** The eight spike directions of the hazard: the corners of a cube. */
function spikeDirections(): Vec3[] {
  const s = 1 / Math.sqrt(3);
  const directions: Vec3[] = [];
  for (const x of [-s, s]) {
    for (const y of [-s, s]) for (const z of [-s, s]) directions.push({ x, y, z });
  }
  return directions;
}

/** A rotation that turns +Y (a cone's axis) toward `direction` (unit length). */
function rotationToward(direction: Vec3) {
  const axis = { x: direction.z, y: 0, z: -direction.x }; // up × direction
  const length = Math.hypot(axis.x, axis.z);
  const angle = Math.acos(Math.min(1, Math.max(-1, direction.y)));
  return quat.fromAxisAngle(
    quat.identity(),
    { x: axis.x / length, y: 0, z: axis.z / length },
    angle,
  );
}

function spawnHazard(world: World, groundY: number, z: number): void {
  const radius = HAZARD_DIAMETER / 2;
  const body = world.spawn({
    name: { value: "hazard" },
    transform: { position: { x: LINEUP_X.hazard, y: groundY + radius + 0.12, z } },
    mesh: {
      shape: "sphere",
      size: { x: HAZARD_DIAMETER, y: HAZARD_DIAMETER, z: HAZARD_DIAMETER },
      color: "hazard",
      family: "glossyPlastic",
    },
    readability: { role: "hazard" },
    idleMotion: { breath: false, pulse: true },
    squash: { airborne: false },
  });
  for (const direction of spikeDirections()) {
    world.spawn({
      transform: {},
      parent: {
        entity: body.id,
        position: { x: direction.x * radius, y: direction.y * radius, z: direction.z * radius },
        rotation: rotationToward(direction),
      },
      mesh: {
        shape: "cone",
        size: { x: 0.22, y: 0.3, z: 0.22 },
        color: "hazard",
        family: "glossyPlastic",
      },
      readability: { role: "hazard" },
    });
  }
  for (const y of [-0.12, 0.12]) {
    const ring = 2 * Math.sqrt(radius * radius - y * y) + 0.06;
    world.spawn({
      transform: {},
      parent: { entity: body.id, position: { x: 0, y, z: 0 } },
      mesh: {
        shape: "torus",
        size: { x: ring, y: 0.07, z: ring },
        color: "hazard-stripe",
        family: "glossyPlastic",
      },
      readability: { role: "hazard" },
    });
  }
}

/** Spawn the five lineup toys standing on `groundY` at depth `z` (used by the Levels' setup). */
export function spawnCharacterLineup(world: World, groundY: number, z: number): void {
  const hero = world.spawn({
    name: { value: "hero" },
    transform: { position: { x: LINEUP_X.hero, y: groundY + HERO_BODY.y / 2, z } },
    mesh: { shape: "capsule", size: { ...HERO_BODY }, color: "hero-primary", family: "vinyl" },
    readability: { role: "player" },
    squash: {},
    lean: {},
    idleMotion: {},
  });
  head(world, hero.id, HERO_BODY.y, "hero-primary", "player");
  const npc = world.spawn({
    name: { value: "npc" },
    transform: { position: { x: LINEUP_X.npc, y: groundY + NPC_BODY.y / 2, z } },
    mesh: {
      shape: "roundedBox",
      size: { ...NPC_BODY },
      cornerRadius: Math.max(bevelFor(NPC_BODY), 0.12),
      color: "dark-wood",
      family: "vinyl",
    },
    readability: { role: "character" },
    squash: {},
    idleMotion: { sway: true },
  });
  head(world, npc.id, NPC_BODY.y, "cream", "character");
  const gear = gearCenter(groundY, z);
  world.spawn({
    name: { value: "gear" },
    // Upright, its round face toward the camera: the cylinder axis turned from +Y to +Z.
    transform: { position: gear, rotation: quat.fromEulerDeg(quat.identity(), 90, 0, 0) },
    mesh: {
      shape: "cylinder",
      size: { x: GEAR_DIAMETER, y: GEAR_THICKNESS, z: GEAR_DIAMETER },
      cornerRadius: 0.03,
      color: "collectible",
      family: "collectible",
    },
    readability: { role: "collectible" },
    idleMotion: { breath: false, spin: true, bob: true },
  });
  spawnHazard(world, groundY, z);
  const crate = { x: CRATE_SIZE, y: CRATE_SIZE, z: CRATE_SIZE };
  world.spawn({
    name: { value: "crate" },
    transform: { position: { x: LINEUP_X.crate, y: groundY + CRATE_SIZE / 2, z } },
    mesh: {
      shape: "roundedBox",
      size: crate,
      cornerRadius: bevelFor(crate),
      color: "wood",
      family: "wood",
    },
    readability: { role: "interactive" },
    jiggle: {},
  });
}
