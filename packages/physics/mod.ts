/**
 * @toyart/physics: Rapier 3D (WASM) integration for every game mode, including 2.5D through axis
 * locks.
 *
 * Responsibilities:
 * - Physics world lifecycle, rigid bodies and colliders created from ECS components.
 * - Kinematic character controller with game-feel knobs: coyote time, jump buffering, variable jump
 *   height, acceleration curves.
 * - Axis locks for 2.5D: side-scrollers lock Z, top-down games operate mostly on XZ.
 * - Floating-origin support: shift all bodies by the recenter offset in one step.
 * - Raycasts and shape queries for gameplay code.
 *
 * Status: stub. See README.md for what this package must not do.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";

/** Placeholder describing this package until real features land. */
export const physicsInfo: PackageInfo = {
  name: "@toyart/physics",
  version: "0.0.0",
  dependsOn: ["@toyart/core"],
};
