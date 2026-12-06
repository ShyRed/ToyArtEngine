/**
 * Pathfinding over a Nav Map (M16 contract §10.2): 8-neighbour A* over cell centres (diagonals only
 * when both orthogonal neighbours are walkable), octile heuristic, deterministic tie-break (lower
 * f, then lower h, then lower cell index), a node cap and string-pulling smoothing with grid
 * line-of-sight. `from` or `to` on a blocked cell snaps to the nearest walkable cell within 2 cells.
 *
 * Costs are in cells: 1 per orthogonal step, √2 per diagonal step. Every walkable cell costs the same
 * (values 2–255 are reserved for costs; M16 writes only 0 and 1). A goal outside every grid is
 * searched toward and ends "partial". A search allocates (it is not a per-Tick operation).
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import { NavLattice, snapToWalkable } from "./nav_lattice.ts";
import { isNavMapInternal, type NavMap } from "./nav_map.ts";
import { type PathCell, smoothCellPath } from "./smooth_path.ts";

/** The outcome of {@link findPath}. */
export type PathStatus = "found" | "partial" | "blocked" | "noData";

/** Options of {@link findPath}. */
export interface FindPathOptions {
  /** Most nodes expanded before the search gives up with "partial"; default 4096. */
  readonly maxNodes?: number;
  /** String-pull the cell path into fewer waypoints; default true. */
  readonly smooth?: boolean;
  /** Allow diagonal steps; default true. */
  readonly allowDiagonal?: boolean;
}

/** Pathfinding's TUNED defaults. */
export const NAV_DEFAULTS: Readonly<{ maxNodes: 4096 }> = Object.freeze({ maxNodes: 4096 });

const SQRT2 = Math.SQRT2;

/** One searched cell. */
interface SearchNode extends PathCell {
  readonly index: number;
  g: number;
  readonly h: number;
  parent: SearchNode | null;
  closed: boolean;
}

/** An open-list entry (a node may have stale entries after a better g was found). */
interface OpenEntry {
  readonly node: SearchNode;
  readonly g: number;
  readonly f: number;
}

/**
 * Writes waypoints (World Positions, y = from.y) into `out` (cleared first); "partial" ends at the
 * reachable cell nearest the goal, "blocked" when start or goal has no walkable cell within 2
 * cells, "noData" when no grid covers the start.
 */
export function findPath(
  map: NavMap,
  from: Vec3,
  to: Vec3,
  out: Vec3[],
  options: FindPathOptions = {},
): PathStatus {
  out.length = 0;
  if (!isNavMapInternal(map)) return "noData";
  const anchor = map.gridAt(from.x, from.z);
  if (anchor === null) return "noData";
  const lattice = new NavLattice(map, anchor);
  const start = snapToWalkable(lattice, from.x, from.z);
  if (start === null) return "blocked";
  const goalColumn = lattice.columnOf(to.x);
  const goalRow = lattice.rowOf(to.z);
  let goal: { column: number; row: number; snapped: boolean } | null = null;
  if (lattice.covered(goalColumn, goalRow)) {
    goal = snapToWalkable(lattice, to.x, to.z);
    if (goal === null) return "blocked";
  }
  const target = goal ?? { column: goalColumn, row: goalRow, snapped: false };
  const search = searchCells(lattice, start, target, options);
  const cells = options.smooth === false ? search.cells : smoothCellPath(lattice, search.cells);
  const found = goal !== null && search.reached;
  for (let i = 1; i < cells.length; i++) {
    out.push({ x: lattice.centreX(cells[i].column), y: from.y, z: lattice.centreZ(cells[i].row) });
  }
  if (found && goal !== null && !goal.snapped) {
    // The exact goal point instead of its cell centre (the cell is the goal's own).
    if (out.length === 0) out.push({ x: to.x, y: from.y, z: to.z });
    else out[out.length - 1] = { x: to.x, y: from.y, z: to.z };
  } else if (out.length === 0) {
    out.push({
      x: lattice.centreX(cells[0].column),
      y: from.y,
      z: lattice.centreZ(cells[0].row),
    });
  }
  return found ? "found" : "partial";
}

/** Octile distance in cells. */
function octile(column: number, row: number, target: PathCell): number {
  const dx = Math.abs(column - target.column);
  const dz = Math.abs(row - target.row);
  return dx + dz + (SQRT2 - 2) * Math.min(dx, dz);
}

/** Open-list order: lower f, then lower h, then lower cell index. */
function before(a: OpenEntry, b: OpenEntry): boolean {
  if (a.f !== b.f) return a.f < b.f;
  if (a.node.h !== b.node.h) return a.node.h < b.node.h;
  return a.node.index < b.node.index;
}

/** The 8 neighbour offsets, orthogonal first. */
const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];

/** A* from `start` toward `target`: the cell path to the target, or to the closed cell nearest it. */
function searchCells(
  lattice: NavLattice,
  start: PathCell,
  target: PathCell,
  options: FindPathOptions,
): { readonly cells: PathCell[]; readonly reached: boolean } {
  const maxNodes = options.maxNodes ?? NAV_DEFAULTS.maxNodes;
  const allowDiagonal = options.allowDiagonal ?? true;
  const nodes = new Map<number, SearchNode>();
  const open = new BinaryHeap<OpenEntry>(before);
  const makeNode = (column: number, row: number): SearchNode => {
    const index = lattice.indexOf(column, row);
    let node = nodes.get(index);
    if (node === undefined) {
      const h = octile(column, row, target);
      node = { column, row, index, g: Infinity, h, parent: null, closed: false };
      nodes.set(index, node);
    }
    return node;
  };
  const first = makeNode(start.column, start.row);
  first.g = 0;
  open.push({ node: first, g: 0, f: first.h });
  let best = first;
  let expanded = 0;
  let reached: SearchNode | null = null;
  while (open.size > 0 && expanded < maxNodes) {
    const entry = open.pop()!;
    const node = entry.node;
    if (node.closed || entry.g !== node.g) continue;
    node.closed = true;
    expanded += 1;
    if (node.h < best.h || (node.h === best.h && node.index < best.index)) best = node;
    if (node.column === target.column && node.row === target.row) {
      reached = node;
      break;
    }
    for (const [dx, dz] of NEIGHBOURS) {
      const column = node.column + dx;
      const row = node.row + dz;
      const diagonal = dx !== 0 && dz !== 0;
      if (diagonal) {
        if (!allowDiagonal) continue;
        if (!lattice.walkable(node.column + dx, node.row) || !lattice.walkable(node.column, row)) {
          continue;
        }
      }
      if (!lattice.walkable(column, row)) continue;
      const neighbour = makeNode(column, row);
      if (neighbour.closed) continue;
      const g = node.g + (diagonal ? SQRT2 : 1);
      if (g >= neighbour.g) continue;
      neighbour.g = g;
      neighbour.parent = node;
      open.push({ node: neighbour, g, f: g + neighbour.h });
    }
  }
  const end = reached ?? best;
  const cells: PathCell[] = [];
  for (let node: SearchNode | null = end; node !== null; node = node.parent) {
    cells.push({ column: node.column, row: node.row });
  }
  cells.reverse();
  return { cells, reached: reached !== null };
}

/** A minimal binary min-heap ordered by `before`. */
class BinaryHeap<T> {
  readonly #items: T[] = [];
  readonly #before: (a: T, b: T) => boolean;

  constructor(before: (a: T, b: T) => boolean) {
    this.#before = before;
  }

  get size(): number {
    return this.#items.length;
  }

  push(item: T): void {
    const items = this.#items;
    items.push(item);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.#before(items[i], items[parent])) break;
      [items[i], items[parent]] = [items[parent], items[i]];
      i = parent;
    }
  }

  pop(): T | undefined {
    const items = this.#items;
    if (items.length === 0) return undefined;
    const top = items[0];
    const last = items.pop()!;
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const left = 2 * i + 1;
        const right = left + 1;
        let smallest = i;
        if (left < items.length && this.#before(items[left], items[smallest])) smallest = left;
        if (right < items.length && this.#before(items[right], items[smallest])) smallest = right;
        if (smallest === i) break;
        [items[i], items[smallest]] = [items[smallest], items[i]];
        i = smallest;
      }
    }
    return top;
  }
}
