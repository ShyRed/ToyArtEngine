/**
 * Level `shelfOne` (M02 contract §11.3, M03 contract §13.5): the first shelf level, a
 * side-scrolling platformer along a bookshelf, in the Storybook Style Preset.
 *
 * Platformer Character Controller (2 m held jump, coyote time, jump buffer, wall jump) on the lane
 * z = 0, side-scroller camera clamped to the shelf. Left to right (meters, floor top y = 0 unless
 * noted):
 *
 * ```text
 *  x:  -3 .. 8   start floor, gear 1
 *       8 .. 10  2 m gap between books
 *      10 .. 15  lying book
 *      15 .. 18.6  book spine leaning at 22.5° up to y = 1.5
 *      18.6 .. 23  book block (top 1.5), gear 2
 *      23 .. 26  3 m gap
 *      26 .. 29  book block (top 1.5)
 *      29 .. 30.5  book spine at 45° down to the floor
 *      30.5 .. 36  floor
 *      36 .. 43  gap with a sliding drawer (Moving Platform), gear 3 above it
 *      43 .. 50  floor with three one-way shelf edges (tops 1.5, 3, 4.5), gear 4 on top
 *      50 .. 52  vertical drawer (lift) from y = 0 to y = 4
 *      52 .. 60  top shelf (top 4), gear 5 and the exit portal `shelfGoal`
 * ```
 *
 * A fall through a gap respawns the Player at the start (`fallRespawn`).
 *
 * Toy materials: shelf boards and bookends are lacquered `wood` (`light-wood`, `dark-wood`),
 * books are `fabric` (cloth covers) and `paper`, drawers `dark-wood`. Behind the books: the back
 * wall with a paper window and Paper Cutout decorations (`shelf_backdrop.ts`).
 *
 * @module
 */

import { defineLevel, type MaterialFamilyId, type SpawnData } from "@toyart/engine";
import { removeCollectedGears } from "../progress.ts";
import { windupPlayer } from "../player.ts";
import { gear, portal, portalArch } from "./gameplay_pieces.ts";
import { block, drawer, oneWayEdge, ramp } from "./graybox.ts";
import { shelfBackdrop } from "./shelf_backdrop.ts";

/** Where the Player starts (capsule center, on the lane z = 0). */
export const SHELF_ONE_START = { x: 0, y: 0.5, z: 0 };
/** Shelf depth (Z) of every book and board. */
const DEPTH = 3;

/** A shelf board (lacquered `light-wood`) whose top is at `top`, from `from` to `to` on X. */
function board(from: number, to: number, top = 0, bottom = -1): SpawnData {
  return block({
    at: { x: (from + to) / 2, y: (top + bottom) / 2, z: 0 },
    size: { x: to - from, y: top - bottom, z: DEPTH },
    color: "light-wood",
    family: "wood",
  });
}

/** A lying book (`fabric` or `paper` cover) whose top is at `top`, from `from` to `to` on X. */
function book(
  from: number,
  to: number,
  color: string,
  family: MaterialFamilyId,
  top = 0,
  bottom = -1,
): SpawnData {
  return block({
    at: { x: (from + to) / 2, y: (top + bottom) / 2, z: 0 },
    size: { x: to - from, y: top - bottom, z: DEPTH },
    color,
    family,
  });
}

/** The two lacquered `dark-wood` bookends that close the Level. */
function bookends(): SpawnData[] {
  return [
    block({ at: { x: -3.5, y: 4, z: 0 }, size: { x: 1, y: 10, z: DEPTH }, color: "dark-wood" }),
    block({ at: { x: 60.5, y: 5, z: 0 }, size: { x: 1, y: 12, z: DEPTH }, color: "dark-wood" }),
  ];
}

/** Gaps between books and the two sloped book spines (22.5° up, 45° down). */
function booksAndSpines(): SpawnData[] {
  const plateau = 1.5;
  const spineRun = plateau / Math.tan((22.5 * Math.PI) / 180); // 3.62 m
  return [
    board(-3, 8),
    book(10, 15, "sky-blue", "fabric"),
    ramp({
      name: "spine22",
      from: { x: 15, y: 0, z: 0 },
      to: { x: 15 + spineRun, y: plateau, z: 0 },
      width: DEPTH,
      color: "coral",
      family: "paper",
    }),
    book(15 + spineRun, 23, "sunflower", "fabric", plateau),
    book(26, 29, "mint", "paper", plateau),
    ramp({
      name: "spine45",
      from: { x: 30.5, y: 0, z: 0 },
      to: { x: 29, y: plateau, z: 0 },
      width: DEPTH,
      color: "lavender",
      family: "fabric",
    }),
    board(30.5, 36),
  ];
}

/** The sliding drawer over the 7 m gap, the one-way shelf edges and the lift to the top shelf. */
function drawersAndEdges(): SpawnData[] {
  return [
    drawer({
      name: "drawerSlide",
      points: [{ x: 37.25, y: -0.25, z: 0 }, { x: 41.75, y: -0.25, z: 0 }],
      size: { x: 2.5, y: 0.5, z: DEPTH },
      speed: 2,
    }),
    book(43, 50, "sky-blue", "fabric"),
    // Each edge is 1.5 m above the one below: reachable with the 2 m held jump.
    oneWayEdge({ top: { x: 46.5, y: 1.5, z: 0 }, width: 3 }),
    oneWayEdge({ top: { x: 46.5, y: 3, z: 0 }, width: 3 }),
    oneWayEdge({ top: { x: 46.5, y: 4.5, z: 0 }, width: 3 }),
    drawer({
      name: "drawerLift",
      points: [{ x: 51, y: -0.25, z: 0 }, { x: 51, y: 3.75, z: 0 }],
      size: { x: 2, y: 0.5, z: DEPTH },
      speed: 1.5,
    }),
    board(52, 60, 4),
  ];
}

/** The five Shelf 1 gears, standing upright toward the side camera. */
function shelfGears(): SpawnData[] {
  return [
    gear({ name: "shelfOneGear1", at: { x: 4, y: 0.6, z: 0 }, facing: "upright" }),
    gear({ name: "shelfOneGear2", at: { x: 21, y: 2.1, z: 0 }, facing: "upright" }),
    gear({ name: "shelfOneGear3", at: { x: 39.5, y: 1.3, z: 0 }, facing: "upright" }),
    gear({ name: "shelfOneGear4", at: { x: 46.5, y: 5.1, z: 0 }, facing: "upright" }),
    gear({ name: "shelfOneGear5", at: { x: 55, y: 4.6, z: 0 }, facing: "upright" }),
  ];
}

const GOAL_AT = { x: 58.5, y: 4, z: 0 };

/** Level "shelfOne": the first shelf (sideScroller, camera clamped to the shelf, Storybook look). */
export const shelfOne = defineLevel({
  name: "shelfOne",
  doc: "Platforming along a bookshelf: book gaps, sloped spines, drawers, one-way edges, 5 gears.",
  perspective: "sideScroller",
  // Instant at the load (the Level switch already hides the cut).
  style: "storybook",
  entities: [
    ...bookends(),
    ...shelfBackdrop(),
    ...booksAndSpines(),
    ...drawersAndEdges(),
    ...shelfGears(),
    portal({ name: "shelfGoal", at: GOAL_AT, target: "tabletop", gearsNeeded: 0 }),
    ...portalArch(GOAL_AT),
  ],
  setup(world) {
    removeCollectedGears(world); // gears spin and bob through their idleMotion Component
    const player = world.spawn(windupPlayer("platformer", SHELF_ONE_START));
    world.spawn({
      name: { value: "camera" },
      camera: {
        follow: player.id,
        rig: "sideScroller",
        bounds: { min: { x: -3, y: -2, z: 0 }, max: { x: 60, y: 10, z: 0 } },
      },
    });
  },
});
