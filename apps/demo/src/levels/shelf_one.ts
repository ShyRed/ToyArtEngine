/**
 * Level `shelfOne` (M02 contract §11.3): the first shelf level, a side-scrolling platformer along a
 * bookshelf.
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
 * @module
 */

import { defineLevel, type SpawnData, tween } from "@toyart/engine";
import { removeCollectedGears } from "../progress.ts";
import { windupPlayer } from "../player.ts";
import { block, decor, drawer, gear, oneWayEdge, portal, portalArch, ramp } from "./graybox.ts";

/** Where the Player starts (capsule center, on the lane z = 0). */
export const SHELF_ONE_START = { x: 0, y: 0.5, z: 0 };
/** Shelf depth (Z) of every book and board. */
const DEPTH = 3;

/** A floor piece (a lying book or a shelf board) whose top is at `top`, from `from` to `to` on X. */
function floor(from: number, to: number, color: string, top = 0, bottom = -1): SpawnData {
  return block({
    at: { x: (from + to) / 2, y: (top + bottom) / 2, z: 0 },
    size: { x: to - from, y: top - bottom, z: DEPTH },
    color,
  });
}

/** The two bookends that close the Level and the drawn back panel. */
function frame(): SpawnData[] {
  return [
    block({ at: { x: -3.5, y: 4, z: 0 }, size: { x: 1, y: 10, z: DEPTH }, color: "dark-wood" }),
    block({ at: { x: 60.5, y: 5, z: 0 }, size: { x: 1, y: 12, z: DEPTH }, color: "dark-wood" }),
    decor({
      at: { x: 28.5, y: 3, z: -1.7 },
      size: { x: 64, y: 12, z: 0.2 },
      color: "warm-paper",
      family: "wood",
    }),
  ];
}

/** Gaps between books and the two sloped book spines (22.5° up, 45° down). */
function booksAndSpines(): SpawnData[] {
  const plateau = 1.5;
  const spineRun = plateau / Math.tan((22.5 * Math.PI) / 180); // 3.62 m
  return [
    floor(-3, 8, "light-wood"),
    floor(10, 15, "sky-blue"),
    ramp({
      name: "spine22",
      from: { x: 15, y: 0, z: 0 },
      to: { x: 15 + spineRun, y: plateau, z: 0 },
      width: DEPTH,
      color: "coral",
    }),
    floor(15 + spineRun, 23, "sunflower", plateau),
    floor(26, 29, "mint", plateau),
    ramp({
      name: "spine45",
      from: { x: 30.5, y: 0, z: 0 },
      to: { x: 29, y: plateau, z: 0 },
      width: DEPTH,
      color: "lavender",
    }),
    floor(30.5, 36, "light-wood"),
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
    floor(43, 50, "sky-blue"),
    // Each edge is 1.5 m above the one below: reachable with the 2 m held jump.
    oneWayEdge({ top: { x: 46.5, y: 1.5, z: 0 }, width: 3 }),
    oneWayEdge({ top: { x: 46.5, y: 3, z: 0 }, width: 3 }),
    oneWayEdge({ top: { x: 46.5, y: 4.5, z: 0 }, width: 3 }),
    drawer({
      name: "drawerLift",
      points: [{ x: 51, y: -0.25, z: 0 }, { x: 51, y: 3.75, z: 0 }],
      size: { x: 2, y: 0.5, z: DEPTH },
      speed: 1.5,
      color: "tomato",
    }),
    floor(52, 60, "coral", 4),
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

/** Level "shelfOne": the first shelf (sideScroller, side-scroller camera with level bounds). */
export const shelfOne = defineLevel({
  name: "shelfOne",
  doc: "Platforming along a bookshelf: book gaps, sloped spines, drawers, one-way edges, 5 gears.",
  perspective: "sideScroller",
  entities: [
    ...frame(),
    ...booksAndSpines(),
    ...drawersAndEdges(),
    ...shelfGears(),
    portal({ name: "shelfGoal", at: GOAL_AT, target: "tabletop", gearsNeeded: 0 }),
    ...portalArch(GOAL_AT),
  ],
  setup(world, { random }) {
    removeCollectedGears(world);
    for (const bobbing of [...world.query({ with: ["gear", "mesh"] }).entities]) {
      tween(world, bobbing, "mesh.offset.position.y", {
        to: 0.15,
        duration: 0.8,
        delay: random.range(0, 0.8),
        repeat: -1,
        yoyo: true,
      });
    }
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
