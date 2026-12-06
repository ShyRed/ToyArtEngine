/**
 * Pathfinding over a Nav Map (M16 contract §10.2): 8-neighbour A* over cell centres (diagonals only
 * when both orthogonal neighbours are walkable), octile heuristic, deterministic tie-break (lower
 * f, then lower h, then lower cell index), a node cap and string-pulling smoothing with grid
 * line-of-sight. `from` or `to` on a blocked cell snaps to the nearest walkable cell within 2 cells.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { NavMap } from "./nav_map.ts";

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

/**
 * Writes waypoints (World Positions, y = from.y) into `out` (cleared first); "partial" ends at the
 * reachable cell nearest the goal, "blocked" when start or goal has no walkable cell within 2
 * cells, "noData" when no grid covers the start.
 */
export function findPath(
  _map: NavMap,
  _from: Vec3,
  _to: Vec3,
  _out: Vec3[],
  _options?: FindPathOptions,
): PathStatus {
  throw new Error("not implemented: findPath");
}
