/**
 * Pathfinding (M16 contract §10.2): an A* table test over ASCII grids (statuses, cell paths without
 * smoothing, corner rules, snapping, the node cap), smoothing by string pulling, paths across Chunk
 * grids, and determinism (the same answer twice and whatever order grids were added in).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { SeededRandom, type Vec3 } from "@toyart/core";
import { findPath, type FindPathOptions, type PathStatus } from "./find_path.ts";
import { createNavMap, type NavMap } from "./nav_map.ts";
import {
  createWalkableGrid,
  type WalkableGrid,
  walkableGridFromCritical,
} from "./walkable_grid.ts";

/** A 1 m grid at the origin from rows of "." (walkable) and "#" (blocked); row 0 is z = 0. */
function asciiGrid(rows: readonly string[], originX = 0, originZ = 0): WalkableGrid {
  const grid = createWalkableGrid({
    originX,
    originZ,
    cellSize: 1,
    width: rows[0].length,
    depth: rows.length,
  });
  rows.forEach((line, row) => {
    for (let column = 0; column < line.length; column++) {
      grid.cells[row * line.length + column] = line[column] === "#" ? 0 : 1;
    }
  });
  return grid;
}

function mapOf(rows: readonly string[]): NavMap {
  const map = createNavMap();
  map.add("grid", asciiGrid(rows));
  return map;
}

/** The centre of a cell (column, row) at y 0. */
function cell(column: number, row: number): Vec3 {
  return { x: column + 0.5, y: 0, z: row + 0.5 };
}

/** Waypoints as "column,row" of their cells. */
function cellsOf(points: readonly Vec3[]): string[] {
  return points.map((point) => `${Math.floor(point.x)},${Math.floor(point.z)}`);
}

interface PathCase {
  readonly name: string;
  readonly rows: readonly string[];
  readonly from: Vec3;
  readonly to: Vec3;
  readonly options?: FindPathOptions;
  readonly status: PathStatus;
  /** Waypoint cells ("column,row"), smoothing off unless the case sets it. */
  readonly cells: readonly string[];
}

const CASES: readonly PathCase[] = [
  {
    name: "straight line",
    rows: ["....."],
    from: cell(0, 0),
    to: cell(4, 0),
    status: "found",
    cells: ["1,0", "2,0", "3,0", "4,0"],
  },
  {
    name: "diagonal through open space",
    rows: ["...", "...", "..."],
    from: cell(0, 0),
    to: cell(2, 2),
    status: "found",
    cells: ["1,1", "2,2"],
  },
  {
    name: "no diagonal past a blocked corner",
    rows: [".#", ".."],
    from: cell(0, 0),
    to: cell(1, 1),
    status: "found",
    cells: ["0,1", "1,1"],
  },
  {
    name: "around a wall",
    rows: [".#.", ".#.", "..."],
    from: cell(0, 0),
    to: cell(2, 0),
    status: "found",
    cells: ["0,1", "0,2", "1,2", "2,2", "2,1", "2,0"],
  },
  {
    name: "orthogonal only",
    rows: ["...", "...", "..."],
    from: cell(0, 0),
    to: cell(2, 2),
    options: { allowDiagonal: false },
    status: "found",
    cells: ["1,0", "1,1", "2,1", "2,2"],
  },
  {
    name: "unreachable goal ends partial at the nearest reachable cell",
    rows: ["..#.", "..#.", "..#."],
    from: cell(0, 1),
    to: cell(3, 1),
    status: "partial",
    cells: ["1,1"],
  },
  {
    name: "a blocked goal snaps to the nearest walkable cell",
    rows: ["...#", "...#"],
    from: cell(0, 0),
    to: cell(3, 0),
    status: "found",
    cells: ["1,0", "2,0"],
  },
  {
    name: "a goal without walkable cells within 2 cells is blocked",
    rows: [".####", "#####", "#####", "#####", "#####"],
    from: cell(0, 0),
    to: cell(4, 4),
    status: "blocked",
    cells: [],
  },
  {
    name: "the node cap ends the search partial",
    rows: ["..........", ".........."],
    from: cell(0, 0),
    to: cell(9, 0),
    options: { maxNodes: 3 },
    status: "partial",
    cells: ["1,0", "2,0"],
  },
  {
    name: "start equals goal",
    rows: ["..."],
    from: { x: 1.2, y: 0, z: 0.7 },
    to: { x: 1.8, y: 0, z: 0.3 },
    status: "found",
    cells: ["1,0"],
  },
];

for (const testCase of CASES) {
  Deno.test(`findPath: ${testCase.name}`, () => {
    const out: Vec3[] = [{ x: 9, y: 9, z: 9 }];
    const status = findPath(mapOf(testCase.rows), testCase.from, testCase.to, out, {
      smooth: false,
      ...testCase.options,
    });
    assertEquals(status, testCase.status);
    assertEquals(cellsOf(out), testCase.cells);
  });
}

Deno.test("found paths end at the exact goal point; waypoints keep from.y", () => {
  const out: Vec3[] = [];
  const to = { x: 4.2, y: 7, z: 0.9 };
  assertEquals(findPath(mapOf(["....."]), { x: 0.5, y: 2, z: 0.5 }, to, out), "found");
  assertEquals(out.at(-1), { x: 4.2, y: 2, z: 0.9 });
  assert(out.every((point) => point.y === 2));
});

Deno.test("no grid under the start is noData; an empty map too", () => {
  const out: Vec3[] = [];
  assertEquals(findPath(createNavMap(), cell(0, 0), cell(1, 0), out), "noData");
  assertEquals(findPath(mapOf(["..."]), { x: -3, y: 0, z: 0 }, cell(1, 0), out), "noData");
  assertEquals(out, []);
});

Deno.test("smoothing pulls the string around a wall to its corners only", () => {
  const rows = [
    ".......",
    ".......",
    "...#...",
    "...#...",
    "...#...",
    ".......",
  ];
  const out: Vec3[] = [];
  assertEquals(findPath(mapOf(rows), cell(0, 3), cell(6, 3), out), "found");
  const raw: Vec3[] = [];
  findPath(mapOf(rows), cell(0, 3), cell(6, 3), raw, { smooth: false });
  assert(out.length < raw.length, `${out.length} < ${raw.length}`);
  // The smoothed path never crosses the wall column through a blocked cell.
  for (const point of out) assert(!(Math.floor(point.x) === 3 && point.z >= 2 && point.z < 5));
});

Deno.test("paths cross from one Chunk grid into the next", () => {
  const map = createNavMap();
  map.add("0,0", asciiGrid(["....", "...."], 0, 0));
  map.add("1,0", asciiGrid(["....", "...."], 4, 0));
  const out: Vec3[] = [];
  assertEquals(findPath(map, cell(0, 0), cell(7, 1), out), "found");
  assertEquals(cellsOf(out), ["7,1"]);
});

/** A seeded random 40 × 40 maze of open cells (about 30 % blocked). */
function randomRows(seed: number): string[] {
  const random = new SeededRandom(seed);
  const rows: string[] = [];
  for (let row = 0; row < 40; row++) {
    let line = "";
    for (let column = 0; column < 40; column++) line += random.float() < 0.3 ? "#" : ".";
    rows.push(line);
  }
  rows[0] = `.${rows[0].slice(1)}`;
  rows[39] = `${rows[39].slice(0, 39)}.`;
  return rows;
}

Deno.test("findPath is deterministic: same answer twice and for any grid order", () => {
  for (let seed = 1; seed <= 8; seed++) {
    const rows = randomRows(seed);
    const top = asciiGrid(rows.slice(0, 20), 0, 0);
    const bottom = asciiGrid(rows.slice(20), 0, 20);
    const forward = createNavMap();
    forward.add("top", top);
    forward.add("bottom", bottom);
    const backward = createNavMap();
    backward.add("bottom", bottom);
    backward.add("top", top);
    const results = [forward, forward, backward].map((map) => {
      const out: Vec3[] = [];
      const status = findPath(map, cell(0, 0), cell(39, 39), out);
      return { status, out };
    });
    assertEquals(results[1], results[0], `seed ${seed}: repeat`);
    assertEquals(results[2], results[0], `seed ${seed}: grid order`);
  }
});

Deno.test("a path crosses Chunk grids whose 300 mm cells do not divide the Chunk size", () => {
  const width = Math.ceil(64000 / 300);
  const data = () => {
    const cells = new Uint8Array(width * width).fill(1);
    // The overhanging last column reads as blocked layout on the server.
    for (let row = 0; row < width; row++) cells[row * width + width - 1] = 0;
    return { cellSizeMm: 300, width, depth: width, cells };
  };
  const map = createNavMap();
  map.add("0,0", walkableGridFromCritical(data(), { x: 0, z: 0 }));
  map.add("1,0", walkableGridFromCritical(data(), { x: 1, z: 0 }));
  const out: Vec3[] = [];
  const status = findPath(map, { x: 60, y: 0, z: 10 }, { x: 70, y: 0, z: 10 }, out);
  assertEquals(status, "found");
});
