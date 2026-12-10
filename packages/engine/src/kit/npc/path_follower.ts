/**
 * Following paths over the `navMap` Resource (M16 contract §9, `pathTo` steering): a search runs
 * when there is no path yet, every `repathS`, when the target moved more than
 * `KIT_DEFAULTS.repathDistanceM`, or when the Nav Map changed. Waypoints are followed with `seek`
 * and the last one with `arrive`. Without a path (`blocked`, `noData`, or no Nav Map) the NPC seeks
 * the target directly.
 *
 * Steady state (between searches) allocates nothing; a search allocates its path.
 *
 * @module
 */

import type { Vec2, Vec3 } from "@toyart/core";
import { findPath, type NavMap, type PathStatus } from "@toyart/world";
import { KIT_DEFAULTS } from "../kit_options.ts";
import { arrive, seek } from "./steering.ts";

/** The `pathFollower` fields the follower reads (defaults when the Component is absent). */
export interface PathFollowerParams {
  readonly repathS: number;
  readonly arriveRadiusM: number;
  readonly maxSearchNodes: number;
}

/** `pathFollower` defaults (§9). */
export const PATH_FOLLOWER_DEFAULTS: PathFollowerParams = /* @__PURE__ */ Object.freeze({
  repathS: 1,
  arriveRadiusM: 0.4,
  maxSearchNodes: 4096,
});

/** Within this distance of a waypoint that is not the last, the follower moves on (m, TUNED). */
export const WAYPOINT_REACHED_M = 0.3;

/** One NPC's path state (kept by the brain per Entity). */
export class PathFollowerState {
  /** The current path's waypoints. */
  path: Vec3[] = [];
  /** The waypoint being steered to. */
  index = 0;
  /** The last search's status, or null before the first. */
  status: PathStatus | null = null;
  /** Tick of the last search (-1: never). */
  searchedTick = -1;
  /** Nav Map version of the last search. */
  mapVersion = -1;
  /** Target of the last search. */
  readonly target = { x: 0, y: 0, z: 0 };

  /** Forgets the path (a state change or a new target kind). */
  reset(): void {
    this.path.length = 0;
    this.index = 0;
    this.status = null;
    this.searchedTick = -1;
  }
}

/** True when a new search is due. */
function searchDue(
  state: PathFollowerState,
  map: NavMap,
  target: Vec3,
  params: PathFollowerParams,
  tick: number,
  tickRateHz: number,
): boolean {
  if (state.searchedTick < 0) return true;
  if (map.version !== state.mapVersion) return true;
  if ((tick - state.searchedTick) / tickRateHz >= params.repathS) return true;
  return Math.hypot(target.x - state.target.x, target.z - state.target.z) >
    KIT_DEFAULTS.repathDistanceM;
}

/**
 * Writes the steering toward `target` along a path into `out` (length ≤ `speed`). Returns true once
 * the NPC is within `arriveRadiusM` of the target (the `arrived` transition).
 */
export function followPath(
  out: Vec2,
  state: PathFollowerState,
  map: NavMap | null,
  from: Vec3,
  target: Vec3,
  speed: number,
  params: PathFollowerParams,
  tick: number,
  tickRateHz: number,
): boolean {
  const arrived = Math.hypot(target.x - from.x, target.z - from.z) <= params.arriveRadiusM;
  if (map !== null && searchDue(state, map, target, params, tick, tickRateHz)) {
    state.status = findPath(map, from, target, state.path, { maxNodes: params.maxSearchNodes });
    state.index = 0;
    state.searchedTick = tick;
    state.mapVersion = map.version;
    state.target.x = target.x;
    state.target.y = target.y;
    state.target.z = target.z;
  }
  const usable = map !== null && (state.status === "found" || state.status === "partial") &&
    state.path.length > 0;
  if (!usable) {
    if (arrived) {
      out.x = 0;
      out.y = 0;
    } else seek(out, from, target, { speed });
    return arrived;
  }
  const path = state.path;
  while (
    state.index < path.length - 1 &&
    Math.hypot(path[state.index].x - from.x, path[state.index].z - from.z) <= WAYPOINT_REACHED_M
  ) state.index += 1;
  const waypoint = path[state.index];
  if (state.index === path.length - 1) {
    arrive(out, from, waypoint, {
      speed,
      slowRadiusM: Math.max(1, params.arriveRadiusM * 2),
      arriveRadiusM: params.arriveRadiusM,
    });
  } else seek(out, from, waypoint, { speed });
  return arrived;
}
