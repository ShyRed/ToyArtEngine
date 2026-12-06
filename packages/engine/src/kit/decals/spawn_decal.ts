/**
 * Spawning decals (M16 contract §16, REN-16): a decal Entity whose transform faces into the surface
 * (−normal). The `decal` Component is `@toyart/render`'s; its renderer loads on the first decal.
 *
 * @module
 */

import type { ColorRef, EntityId, Vec3, World } from "@toyart/core";
import type { AssetId } from "@toyart/assets";

/** Options of {@link spawnDecal}. */
export interface SpawnDecalOptions {
  readonly texture: AssetId;
  /** The surface point (World Position). */
  readonly position: Vec3;
  /** The surface normal at `position`. */
  readonly normal: Vec3;
  /** Rotation around the normal; default 0. */
  readonly rotationDeg?: number;
  /** Projector box; default {1, 0.5, 1}. */
  readonly size?: Vec3;
  readonly color?: ColorRef;
  /** 0–1; default 1. */
  readonly opacity?: number;
  /** 0 = permanent (default). */
  readonly lifetimeS?: number;
}

/** Spawns a decal Entity (transform faces −normal) and returns it. */
export function spawnDecal(_world: World, _options: SpawnDecalOptions): EntityId {
  throw new Error("not implemented: spawnDecal");
}
