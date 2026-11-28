/**
 * Shared argument checks and lookups of the physics helpers (`impulses.ts`, `teleport.ts`) and the
 * query argument checks (`query_arguments.ts`).
 *
 * @module
 */

import type { ValidationProblem, Vec3, World } from "@toyart/core";
import type { PhysicsWorldState } from "./physics_world_state.ts";

/** Append a problem for each non-finite component of `v` (no allocation when all are finite). */
export function checkFiniteVec(
  v: Readonly<Vec3> | undefined,
  path: string,
  problems: ValidationProblem[],
): void {
  checkAxis(v?.x, path, "x", problems);
  checkAxis(v?.y, path, "y", problems);
  checkAxis(v?.z, path, "z", problems);
}

function checkAxis(
  value: number | undefined,
  path: string,
  axis: string,
  problems: ValidationProblem[],
): void {
  if (Number.isFinite(value)) return;
  problems.push({
    path: `${path}.${axis}`,
    message: "must be a finite number",
    received: String(value),
  });
}

/** Append a problem unless `value` is finite (and >= 0 or > 0 for those ranges). */
export function checkFiniteNumber(
  value: number | undefined,
  path: string,
  problems: ValidationProblem[],
  range: "any" | "nonNegative" | "positive" = "any",
): void {
  const finite = typeof value === "number" && Number.isFinite(value);
  const ok = finite &&
    (range === "any" || (range === "positive" ? value > 0 : value >= 0));
  if (ok) return;
  const message = range === "positive"
    ? "must be a finite number > 0"
    : range === "nonNegative"
    ? "must be a finite number >= 0"
    : "must be a finite number";
  problems.push({ path, message, received: String(value) });
}

/** The physics Resource of `world` as its implementation type. */
export function physicsStateOf(world: World): PhysicsWorldState {
  return world.resource("physics") as PhysicsWorldState;
}
