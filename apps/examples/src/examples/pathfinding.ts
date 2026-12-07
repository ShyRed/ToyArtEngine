/**
 * Example "pathfinding" (PROC-23, WLD-16): the gardener walks from the shed to the well through a
 * hedge maze with `steer: "pathTo"`, rests, and walks back home.
 *
 * Paths come from the kit's `navMap` Resource, a set of Walkable Grids (0 blocked, 1 walkable). In a
 * generated Level the kit fills it from the Critical Generator `walkable@1`; this hand-made Level
 * adds its own grid in `setup` from the hedge rectangles ({@link gardenGrid}). The same setup calls
 * `findPath` once and drops a pebble on each waypoint, so the route is visible.
 *
 * @module
 */

import { defineLevel, type SpawnData, type Vec3 } from "@toyart/engine";
import { createWalkableGrid, findPath, type WalkableGrid } from "@toyart/engine/kit";
import { defineExample } from "../define_example.ts";
import { block, ground, marker, npcState, spawnPlayer, transition } from "../example_scene.ts";

/** The garden: 20 × 16 m around the origin, one walkable cell per metre. */
export const GARDEN = { originX: -10, originZ: -8, width: 20, depth: 16, cellSize: 1 } as const;
/** The gardener's home (the shed) and the well. */
export const SHED: Vec3 = { x: -8, y: 0.5, z: 6 };
export const WELL: Vec3 = { x: 8, y: 0.5, z: -6 };

/** Hedges as x/z rectangles: the maze the path goes around. */
const HEDGES = [
  { minX: -3.5, maxX: -2.5, minZ: -8, maxZ: 4 },
  { minX: 2.5, maxX: 3.5, minZ: -4, maxZ: 8 },
] as const;
/** How far cells next to a hedge stay blocked (half the gardener's width, m). */
const CLEARANCE_M = 0.4;

/** The Walkable Grid of the garden: cells overlapping a hedge (grown by the clearance) blocked. */
export function gardenGrid(): WalkableGrid {
  const grid = createWalkableGrid({ ...GARDEN, fill: 1 });
  for (let row = 0; row < grid.depth; row++) {
    for (let column = 0; column < grid.width; column++) {
      const minX = grid.originX + column * grid.cellSize;
      const minZ = grid.originZ + row * grid.cellSize;
      const blocked = HEDGES.some((hedge) =>
        minX < hedge.maxX + CLEARANCE_M && minX + grid.cellSize > hedge.minX - CLEARANCE_M &&
        minZ < hedge.maxZ + CLEARANCE_M && minZ + grid.cellSize > hedge.minZ - CLEARANCE_M
      );
      if (blocked) grid.cells[row * grid.width + column] = 0;
    }
  }
  return grid;
}

/** A hedge block for each rectangle. */
function hedges(): SpawnData[] {
  return HEDGES.map((hedge, index) =>
    block(
      `hedge${index}`,
      { x: (hedge.minX + hedge.maxX) / 2, y: 0.6, z: (hedge.minZ + hedge.maxZ) / 2 },
      { x: hedge.maxX - hedge.minX, y: 1.2, z: hedge.maxZ - hedge.minZ },
      "felt-grass",
      "felt",
    )
  );
}

/** The example: a gardener walking a path around two hedges and back. */
export const pathfindingExample = defineExample({
  name: "pathfinding",
  titleKey: "examples.pathfinding",
  doc: "Watch the gardener walk around the hedges to the well and back; pebbles mark the path.",
  plugins: [],
  level: defineLevel({
    name: "pathfinding",
    perspective: "topDown",
    entities: [
      ground(GARDEN.width, GARDEN.depth),
      ...hedges(),
      block("shed", { x: -8, y: 0.75, z: 7.2 }, { x: 2, y: 1.5, z: 1.2 }, "wood"),
      block("well", { x: 8, y: 0.4, z: -7.2 }, { x: 1.2, y: 0.8, z: 1.2 }, "cliff-stone", "clay"),
      {
        name: { value: "gardener" },
        transform: { position: { ...SHED } },
        mesh: { shape: "capsule", size: { x: 0.5, y: 1, z: 0.5 }, color: "mint", family: "felt" },
        pathFollower: { repathS: 1, arriveRadiusM: 0.4 },
        npcBrain: {
          initial: "toWell",
          states: [
            npcState("toWell", "pathTo", {
              target: "point",
              point: { ...WELL },
              speed: 0.7,
              transitions: [transition("rest", "arrived")],
            }),
            npcState("rest", "idle", { transitions: [transition("toShed", "afterSeconds", 2)] }),
            npcState("toShed", "pathTo", {
              target: "home",
              speed: 0.7,
              transitions: [transition("done", "arrived")],
            }),
            npcState("done", "idle"),
          ],
        },
      },
    ],
    setup(world) {
      const grid = gardenGrid();
      world.resource("navMap").add("garden", grid);
      const waypoints: Vec3[] = [];
      findPath(world.resource("navMap"), SHED, WELL, waypoints);
      waypoints.forEach((point, index) => {
        world.spawn(
          marker(`pebble${index}`, { x: point.x, y: 0.05, z: point.z }, "sunflower", 0.1),
        );
      });
      spawnPlayer(world, { position: { x: 0, y: 0.5, z: 6 } });
    },
  }),
});
