/**
 * Level `tabletop` (M02 contract §11.3, M03 contract §13.5): the hub, a diorama on the big
 * play table, in the Diorama Style Preset.
 *
 * Top-down Character Controller (dash on, jump off) under the three-quarter camera. Map (meters,
 * +X east, +Z south = toward the camera):
 *
 * ```text
 *  z=-8 +---------------------------------------------------+
 *       | ramp ==> [book stack]==lane A==   gap  ==A== (g5) |
 *       |          [  (g4)    ]==lane B====  gap  =B== (g6) |
 *       |   (g2)       ^ ramp                               |
 *       | ==rails==  ==rails==                              |
 *       |        crossing      (g1)                         |
 *       |     [rug (g3)]                          [portal]  |
 *       |                     player                        |
 *  z=+8 +---------------------------------------------------+
 *      x=-12                                              x=+12
 * ```
 *
 * The two dash lanes run along the top of book stacks 1.5 m above the table; each has a 2.5 m gap
 * that only a dash (16 m/s for 0.18 s, about 2.93 m, no gravity) crosses. Three gears open the
 * portal to Shelf 1.
 *
 * Toy materials: the table and its border are lacquered `wood`, the rug is `felt` with felt
 * tufts, the train rails `paintedMetal`, the book stack `fabric` and `paper` books, the loose
 * blocks `glossyPlastic`. Every color is a Shared Palette Slot.
 *
 * @module
 */

import { defineLevel, type SpawnData } from "@toyart/engine";
import { removeCollectedGears } from "../progress.ts";
import { windupPlayer } from "../player.ts";
import { gear, portal, portalArch } from "./gameplay_pieces.ts";
import { block, decor, ramp } from "./graybox.ts";

/** Where the Player starts (capsule center). */
export const TABLETOP_START = { x: 0, y: 0.5, z: 5 };
/** Top of the book stack and the dash lanes. */
export const DASH_LANE_HEIGHT = 1.5;
/** Gears the Player needs (in total) to open the portal to Shelf 1. */
export const SHELF_PORTAL_GEARS = 3;

/** The lacquered table top, its wooden-block border and a few loose plastic toy blocks. */
function tableAndWalls(): SpawnData[] {
  return [
    block({ name: "table", at: { x: 0, y: -0.5, z: 0 }, size: { x: 24, y: 1, z: 16 } }),
    block({ at: { x: 0, y: 1.25, z: -7.75 }, size: { x: 24, y: 2.5, z: 0.5 }, color: "wood" }),
    block({ at: { x: 0, y: 0.5, z: 7.75 }, size: { x: 24, y: 1, z: 0.5 }, color: "wood" }),
    block({ at: { x: -11.75, y: 1.25, z: 0 }, size: { x: 0.5, y: 2.5, z: 15 }, color: "wood" }),
    block({ at: { x: 11.75, y: 1.25, z: 0 }, size: { x: 0.5, y: 2.5, z: 15 }, color: "wood" }),
    // Loose toy blocks to steer around.
    block({
      at: { x: -8.5, y: 0.5, z: 6 },
      size: { x: 1, y: 1, z: 1 },
      color: "sky-blue",
      family: "glossyPlastic",
    }),
    block({
      at: { x: 4.5, y: 0.5, z: 3.5 },
      size: { x: 1, y: 1, z: 1 },
      color: "sunflower",
      family: "glossyPlastic",
    }),
    block({
      at: { x: 6.5, y: 0.75, z: 0.5 },
      size: { x: 1.5, y: 1.5, z: 1.5 },
      color: "coral",
      family: "glossyPlastic",
    }),
  ];
}

/** A felt rug with a cream border: drawn only, flat on the table, with cosmetic felt tufts. */
function rug(): SpawnData[] {
  return [
    decor({ at: { x: -6, y: 0.01, z: 3.5 }, size: { x: 7, y: 0.02, z: 5 }, color: "cream" }),
    decor({
      at: { x: -6, y: 0.02, z: 3.5 },
      size: { x: 5.6, y: 0.02, z: 3.6 },
      color: "felt-grass",
    }),
    // Tufts are cosmetic scatter (density scales with the Quality Preset); headless draws nothing.
    {
      transform: { position: { x: -6, y: 0.03, z: 3.5 } },
      feltTufts: { width: 5.4, depth: 3.4, density: 8, seed: 3, color: "felt-grass" },
    },
  ];
}

/**
 * A toy train track: `tomato` `paintedMetal` rails as low walls (0.4 m, too high to step over) from
 * the west wall to x = -1.5, with a level crossing at x -5.5..-4. Wooden sleepers are drawn only.
 */
function trainTrack(): SpawnData[] {
  const rail = { y: 0.4, z: 0.15 };
  const segments = [{ from: -11.5, to: -5.5 }, { from: -4, to: -1.5 }];
  const rails = segments.flatMap(({ from, to }) =>
    [0.1, 0.9].map((z) =>
      block({
        at: { x: (from + to) / 2, y: 0.2, z },
        size: { x: to - from, ...rail },
        color: "tomato",
        family: "paintedMetal",
      })
    )
  );
  const sleepers = Array.from({ length: 13 }, (_, i) =>
    decor({
      at: { x: -11 + i * 0.8, y: 0.015, z: 0.5 },
      size: { x: 0.3, y: 0.03, z: 1.3 },
      color: "dark-wood",
      family: "wood",
    }));
  return [...rails, ...sleepers];
}

/**
 * The book stack (top 1.5 m: cloth-bound `fabric` books around a `paper` one) with two wooden ramps
 * up and two dash lanes (`paper` books) with 2.5 m gaps.
 */
function bookStackAndDashLanes(): SpawnData[] {
  const top = DASH_LANE_HEIGHT;
  const laneA = -6.9;
  const laneB = -4.6;
  const lane = (name: string, z: number, from: number, to: number, color: string) =>
    block({
      name,
      at: { x: (from + to) / 2, y: top / 2, z },
      size: { x: to - from, y: top, z: 1.2 },
      color,
      family: "paper",
    });
  return [
    block({
      at: { x: 0, y: 0.25, z: -5.75 },
      size: { x: 4.4, y: 0.5, z: 3.7 },
      color: "sky-blue",
      family: "fabric",
    }),
    block({
      at: { x: 0, y: 0.75, z: -5.75 },
      size: { x: 4.2, y: 0.5, z: 3.6 },
      color: "coral",
      family: "paper",
    }),
    block({
      name: "bookStack",
      at: { x: 0, y: 1.25, z: -5.75 },
      size: { x: 4, y: 0.5, z: 3.5 },
      color: "sunflower",
      family: "fabric",
    }),
    // 22.6° from the south, 20.6° from the west.
    ramp({
      name: "southRamp",
      from: { x: 0, y: 0, z: -0.4 },
      to: { x: 0, y: top, z: -4 },
      width: 2,
    }),
    ramp({
      name: "westRamp",
      from: { x: -6, y: 0, z: -5.75 },
      to: { x: -2, y: top, z: -5.75 },
      width: 2,
    }),
    lane("laneA1", laneA, 2, 5, "mint"),
    lane("laneA2", laneA, 7.5, 11.5, "mint"),
    lane("laneB1", laneB, 2, 6, "lavender"),
    lane("laneB2", laneB, 8.5, 11.5, "lavender"),
  ];
}

/** The six Tabletop gears: three on the table, one on the book stack, one at each lane end. */
function tabletopGears(): SpawnData[] {
  const up = DASH_LANE_HEIGHT + 0.6;
  return [
    gear({ name: "tabletopGear1", at: { x: 0, y: 0.6, z: 1.5 }, facing: "flat" }),
    gear({ name: "tabletopGear2", at: { x: -8, y: 0.6, z: -2 }, facing: "flat" }),
    gear({ name: "tabletopGear3", at: { x: -6, y: 0.6, z: 3.5 }, facing: "flat" }),
    gear({ name: "tabletopGear4", at: { x: 0, y: up, z: -6 }, facing: "flat" }),
    gear({ name: "tabletopGear5", at: { x: 10.5, y: up, z: -6.9 }, facing: "flat" }),
    gear({ name: "tabletopGear6", at: { x: 10.5, y: up, z: -4.6 }, facing: "flat" }),
  ];
}

const PORTAL_AT = { x: 9, y: 0, z: 5 };

/** Level "tabletop": the hub (top-down, three-quarter camera on the Player, Diorama look). */
export const tabletop = defineLevel({
  name: "tabletop",
  doc:
    "The hub on the play table: dash lanes, ramps up a book stack, 6 gears, a portal to Shelf 1.",
  perspective: "topDown",
  // Instant at the load (the Level switch already hides the cut).
  style: "diorama",
  entities: [
    ...tableAndWalls(),
    ...rug(),
    ...trainTrack(),
    ...bookStackAndDashLanes(),
    ...tabletopGears(),
    portal({
      name: "shelfPortal",
      at: PORTAL_AT,
      target: "shelfOne",
      gearsNeeded: SHELF_PORTAL_GEARS,
    }),
    ...portalArch(PORTAL_AT),
    {
      name: { value: "lamp" },
      transform: { position: { x: 9, y: 2, z: 4 } },
      light: { kind: "point", intensity: 1.5, range: 4 },
    },
  ],
  setup(world) {
    removeCollectedGears(world); // gears spin and bob through their idleMotion Component
    const player = world.spawn(windupPlayer("topDown", TABLETOP_START));
    // rig "auto" is the three-quarter rig in the topDown Perspective; it follows the Player.
    world.spawn({ name: { value: "camera" }, camera: { follow: player.id, rig: "auto" } });
  },
});
