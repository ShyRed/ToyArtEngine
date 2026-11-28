/**
 * Floating Origin shifts (PHY-16 seam; M02 contract §7.2): when `floatingOrigin.version` changes
 * (a Recenter, M13), every body and static collider moves by the origin delta in one pass before
 * anything else in `physics.sync`, keeping velocities, sleep state and contacts. World Positions do
 * not change, so nothing is written back.
 *
 * @module
 */

import type { FloatingOrigin, Vec3, World } from "@toyart/core";
import type { PhysicsBackend } from "../backend/physics_backend.ts";

/**
 * The origin the backend's bodies were built for, kept by the physics Resource. Bodies are built
 * and converted relative to it (not to the live Resource), so a body spawned between a Recenter and
 * the next `physics.sync` is shifted together with the others instead of twice.
 */
export class OriginTracker {
  version = 0;
  readonly position: Vec3 = { x: 0, y: 0, z: 0 };
  readonly #delta: Vec3 = { x: 0, y: 0, z: 0 };

  /** Start tracking `origin` (the backend's bodies are built relative to it from now on). */
  reset(origin: Readonly<FloatingOrigin>): void {
    this.version = origin.version;
    this.position.x = origin.position.x;
    this.position.y = origin.position.y;
    this.position.z = origin.position.z;
  }

  /**
   * Shift every body by (old origin − new origin) when the version changed. Returns true when it
   * shifted. Allocation-free.
   */
  shiftIfChanged(origin: Readonly<FloatingOrigin>, backend: PhysicsBackend): boolean {
    if (origin.version === this.version) return false;
    this.#delta.x = this.position.x - origin.position.x;
    this.#delta.y = this.position.y - origin.position.y;
    this.#delta.z = this.position.z - origin.position.z;
    backend.shiftOrigin(this.#delta);
    this.reset(origin);
    return true;
  }
}

/** The tracked origin of the physics Resource of `world` (backends read it at build time). */
export function trackedOrigin(world: World): OriginTracker {
  return (world.resource("physics") as unknown as { readonly origin: OriginTracker }).origin;
}
