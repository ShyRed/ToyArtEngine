/**
 * Argument checks of the `physics` Resource's queries (M02 contract §4.5, TAE6301). Valid arguments
 * take an allocation-free fast path (cameras call `shapeCast` every Frame, gameplay may query every
 * Tick: PERF-05 rule 4); the problem list is built only when something is wrong, with the shared
 * helper checks so messages read the same as the other physics helpers'.
 *
 * @module
 */

import type { ValidationProblem, Vec3 } from "@toyart/core";
import { checkFiniteNumber, checkFiniteVec } from "./physics_helpers_shared.ts";
import type { QueryShape } from "./physics_world.ts";

function isFiniteVec(v: Readonly<Vec3> | undefined): boolean {
  return v !== undefined && v !== null && Number.isFinite(v.x) && Number.isFinite(v.y) &&
    Number.isFinite(v.z);
}

function isPositive(value: number | undefined): boolean {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** True for a sphere, box or capsule with finite positive sizes. Allocation-free. */
export function isValidQueryShape(shape: QueryShape | undefined): boolean {
  switch (shape?.kind) {
    case "sphere":
      return isPositive(shape.radius);
    case "box":
      return isPositive(shape.size?.x) && isPositive(shape.size?.y) && isPositive(shape.size?.z);
    case "capsule":
      return isPositive(shape.height) && isPositive(shape.radius);
    default:
      return false;
  }
}

/** Append the problems of a query shape. */
export function checkQueryShape(
  shape: QueryShape | undefined,
  problems: ValidationProblem[],
): void {
  switch (shape?.kind) {
    case "sphere":
      checkFiniteNumber(shape.radius, "shape.radius", problems, "positive");
      return;
    case "box":
      checkFiniteNumber(shape.size?.x, "shape.size.x", problems, "positive");
      checkFiniteNumber(shape.size?.y, "shape.size.y", problems, "positive");
      checkFiniteNumber(shape.size?.z, "shape.size.z", problems, "positive");
      return;
    case "capsule":
      checkFiniteNumber(shape.height, "shape.height", problems, "positive");
      checkFiniteNumber(shape.radius, "shape.radius", problems, "positive");
      return;
    default:
      problems.push({
        path: "shape.kind",
        message: 'must be "sphere", "box" or "capsule"',
        received: String((shape as { kind?: unknown } | undefined)?.kind),
      });
  }
}

/**
 * Problems of a raycast (`shape` null) or shape cast's arguments, or null when they are fine
 * (allocation-free then).
 */
export function castProblems(
  origin: Readonly<Vec3>,
  direction: Readonly<Vec3>,
  maxDistance: number,
  shape: QueryShape | null,
): ValidationProblem[] | null {
  if (
    isFiniteVec(origin) && isFiniteVec(direction) &&
    (direction.x !== 0 || direction.y !== 0 || direction.z !== 0) &&
    Number.isFinite(maxDistance) && maxDistance >= 0 &&
    (shape === null || isValidQueryShape(shape))
  ) return null;
  const problems: ValidationProblem[] = [];
  checkFiniteVec(origin, "origin", problems);
  checkFiniteVec(direction, "direction", problems);
  if (direction?.x === 0 && direction.y === 0 && direction.z === 0) {
    problems.push({ path: "direction", message: "must not be zero length", received: "{0,0,0}" });
  }
  checkFiniteNumber(maxDistance, "maxDistance", problems, "nonNegative");
  if (shape !== null) checkQueryShape(shape, problems);
  return problems;
}

/** Problems of an overlap's arguments, or null when they are fine (allocation-free then). */
export function overlapProblems(
  shape: QueryShape,
  position: Readonly<Vec3>,
): ValidationProblem[] | null {
  if (isFiniteVec(position) && isValidQueryShape(shape)) return null;
  const problems: ValidationProblem[] = [];
  checkFiniteVec(position, "position", problems);
  checkQueryShape(shape, problems);
  return problems;
}
