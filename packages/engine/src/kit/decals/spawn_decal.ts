/**
 * Spawning decals (M16 contract §16, REN-16): a decal Entity whose transform faces into the surface
 * (−normal). The `decal` Component is `@toyart/render`'s; its renderer loads on the first decal.
 *
 * Box space of the decal: local +Y is the surface normal (the decal projects along −Y, into the
 * surface), `rotationDeg` turns the texture around the normal. Decal Entities are visual, never
 * saved and never replicated; headless Games keep them and draw nothing (the browser renderer
 * fades and despawns those with a `lifetimeS`).
 *
 * @module
 */

import { type ColorRef, type EntityId, type Quat, quat, type Vec3, type World } from "@toyart/core";
import type { AssetId } from "@toyart/assets";
import { kitErrors } from "../kit_errors.ts";

/** Options of {@link spawnDecal}. */
export interface SpawnDecalOptions {
  /** A `texture.*` Asset ID. */
  readonly texture: AssetId;
  /** The surface point (World Position). */
  readonly position: Vec3;
  /** The surface normal at `position` (any length > 0). */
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

/**
 * Spawns a decal Entity (transform at `position`, local +Y along `normal`, so it faces −normal)
 * and returns it. A zero or non-finite normal fails with TAE9032; the `decal` fields are checked
 * by the Component schema (TAE1003 with validation on). Outside phases it exists at once; inside a
 * phase it appears at the phase-end flush.
 */
export function spawnDecal(world: World, options: SpawnDecalOptions): EntityId {
  const { normal } = options;
  const length = Math.hypot(normal.x, normal.y, normal.z);
  if (!Number.isFinite(length) || length === 0) {
    throw kitErrors.invalidKitComponent({
      entity: "spawnDecal",
      component: "decal",
      problem: `needs a non-zero surface normal (got ${normal.x}, ${normal.y}, ${normal.z})`,
    });
  }
  const rotation = decalRotation(quat.identity(), normal, options.rotationDeg ?? 0);
  const entity = world.spawn({
    transform: { position: { ...options.position }, rotation },
    decal: {
      texture: options.texture,
      ...(options.size === undefined ? {} : { size: { ...options.size } }),
      ...(options.color === undefined ? {} : { color: options.color }),
      ...(options.opacity === undefined ? {} : { opacity: options.opacity }),
      ...(options.lifetimeS === undefined ? {} : { lifetimeS: options.lifetimeS }),
    },
  });
  return entity.id;
}

/**
 * The rotation that turns +Y onto `normal` (shortest arc), then by `rotationDeg` around it. Written
 * into `out` and returned. `normal` must be non-zero.
 */
export function decalRotation(out: Quat, normal: Readonly<Vec3>, rotationDeg: number): Quat {
  const length = Math.hypot(normal.x, normal.y, normal.z);
  const ny = Math.max(-1, Math.min(1, normal.y / length));
  // Axis of +Y × n = (nz, 0, −nx); straight down has no unique axis: turn around X.
  const axisLength = Math.hypot(normal.z, normal.x);
  const arc = axisLength < 1e-9
    ? quat.fromAxisAngle(quat.identity(), X_AXIS, ny < 0 ? Math.PI : 0)
    : quat.fromAxisAngle(
      quat.identity(),
      { x: normal.z / axisLength, y: 0, z: -normal.x / axisLength },
      Math.acos(ny),
    );
  const spin = quat.fromAxisAngle(quat.identity(), Y_AXIS, (rotationDeg * Math.PI) / 180);
  return quat.multiply(out, arc, spin);
}

const X_AXIS: Readonly<Vec3> = /* @__PURE__ */ Object.freeze({ x: 1, y: 0, z: 0 });
const Y_AXIS: Readonly<Vec3> = /* @__PURE__ */ Object.freeze({ x: 0, y: 1, z: 0 });
