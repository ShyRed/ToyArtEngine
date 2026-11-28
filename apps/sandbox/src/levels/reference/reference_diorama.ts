/**
 * Level "referenceDiorama" (STY-13, M03 contract §13.1): the Diorama art-style reference on a
 * 24 × 16 m felt board under the fixed three-quarter camera. QA-04 captures it at every Quality
 * Preset, under Storybook (split view) and as a 50/50 blend, so it uses only
 * `SHARED_PALETTE_SLOTS`.
 *
 * Layout (camera looks toward -z, aimed at (0, 0, 2) just behind the lineup):
 *
 * | Group                | Where                                                       |
 * | -------------------- | ----------------------------------------------------------- |
 * | felt tufts           | 8 × 6 m patch at (-6, 0, -3), seed 1, density 12            |
 * | material sphere grid | 5 × 3, spacing 1.4 m, centered at (4.5, 0, -3.5)            |
 * | Kit Piece set        | strip at z = -1, x -0.9 .. 9.4                              |
 * | character lineup     | z = +2.5, x = -4.5 .. 4.5                                   |
 * | Paper Cutout row     | z = +5.5, facing the camera                                 |
 * | particles            | sparkle at Tick 18 over the gear, puff at Tick 20 at the hero's feet, dust motes over the center |
 *
 * No Player, no `playerInput`, no physics bodies: the Level is the same headless and in a browser.
 *
 * @module
 */

import { defineLevel, type LevelDefinition, type SpawnData } from "@toyart/engine";
import { gearCenter, heroFeet, spawnCharacterLineup } from "./character_lineup.ts";
import { cutoutRow } from "./cutout_row.ts";
import { dioramaKitPieces } from "./kit_piece_set.ts";
import { materialSphereGrid } from "./material_grid.ts";
import { threeQuarterReferenceCamera } from "./reference_camera.ts";
import { at, roundedBlock } from "./reference_shapes.ts";

/** The felt board's size (x, z), in meters; its top is at y = 0. */
export const REFERENCE_BOARD = { x: 24, z: 16 } as const;

/** Depth of the character lineup. */
export const DIORAMA_LINEUP_Z = 2.5;

/**
 * Where the fixed camera aims: just behind the lineup, so the hero sits in the middle of the
 * tilt-shift sharp band (diorama.md: the player is always inside it) and the Paper Cutout row
 * stays fully in frame.
 */
export const DIORAMA_CAMERA_AIM_Z = DIORAMA_LINEUP_Z - 0.5;

/** The board, its wooden-block border and the felt tufts. */
function ground(): SpawnData[] {
  const { x, z } = REFERENCE_BOARD;
  const rail = 0.3;
  return [
    roundedBlock(at(0, -0.2, 0), at(x, 0.4, z), {
      family: "felt",
      color: "felt-grass",
      name: "board",
    }),
    roundedBlock(at(0, 0.05, -(z + rail) / 2), at(x + 2 * rail, 0.5, rail), {
      family: "wood",
      color: "wood",
      name: "borderBack",
    }),
    roundedBlock(at(0, 0.05, (z + rail) / 2), at(x + 2 * rail, 0.5, rail), {
      family: "wood",
      color: "wood",
      name: "borderFront",
    }),
    roundedBlock(at(-(x + rail) / 2, 0.05, 0), at(rail, 0.5, z), {
      family: "wood",
      color: "wood",
      name: "borderLeft",
    }),
    roundedBlock(at((x + rail) / 2, 0.05, 0), at(rail, 0.5, z), {
      family: "wood",
      color: "wood",
      name: "borderRight",
    }),
    {
      name: { value: "tufts" },
      transform: { position: { x: -6, y: 0, z: -3 } },
      feltTufts: { width: 8, depth: 6, density: 12, seed: 1, color: "felt-grass" },
    },
  ];
}

/** The seeded particle sources of a reference Level whose lineup stands on `groundY` at `z`. */
export function referenceParticles(groundY: number, z: number, motes: SpawnData["transform"]) {
  const gear = gearCenter(groundY, z);
  return [
    {
      name: { value: "sparkleBurst" },
      transform: { position: { x: gear.x, y: gear.y + 0.5 + 0.4, z: gear.z } },
      scheduledBurst: { preset: "sparkle", afterTicks: 18, seed: 7 },
    },
    {
      name: { value: "landingPuffBurst" },
      transform: { position: heroFeet(groundY, z) },
      scheduledBurst: { preset: "landingPuff", afterTicks: 20, seed: 11 },
    },
    {
      name: { value: "dustMotes" },
      transform: motes,
      particleEmitter: { preset: "dustMotes", rate: 4, seed: 3 },
    },
  ] satisfies SpawnData[];
}

/** Level "referenceDiorama" (topDown, style diorama): the Diorama art-style reference. */
export function referenceDiorama(): LevelDefinition {
  return defineLevel({
    name: "referenceDiorama",
    doc:
      "Diorama art-style reference: felt board, material sphere grid, character lineup, Kit Pieces, Paper Cutouts, seeded particles.",
    perspective: "topDown",
    style: "diorama",
    entities: [
      ...ground(),
      ...materialSphereGrid(at(4.5, 0, -3.5)),
      ...dioramaKitPieces(1.5, -1),
      ...cutoutRow(0, 0, 5.5, "camera"),
      ...referenceParticles(0, DIORAMA_LINEUP_Z, { position: at(0, 1.5, 0) }),
      threeQuarterReferenceCamera(at(0, 0, DIORAMA_CAMERA_AIM_Z)),
    ],
    setup(world) {
      spawnCharacterLineup(world, 0, DIORAMA_LINEUP_Z);
    },
  });
}
